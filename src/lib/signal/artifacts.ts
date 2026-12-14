import type {
  ArtifactEvent,
  ArtifactThresholds,
  ArtifactType,
  EpochQualityMetrics,
  RRIntervalRecord,
} from "@/lib/domain/types";

export interface ArtifactProcessingResult {
  processed: RRIntervalRecord[];
  artifactEvents: ArtifactEvent[];
  quality: EpochQualityMetrics;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? 0;
  return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

/**
 * Validates raw RR intervals and produces traceable NN intervals without
 * ever mutating `rawRR1024` or `rrMilliseconds`.
 */
export function processEpochArtifacts(
  rawRecords: RRIntervalRecord[],
  epochId: string,
  plannedDurationSeconds: number,
  dropoutCount: number,
  thresholds: ArtifactThresholds,
): ArtifactProcessingResult {
  const artifactEvents: ArtifactEvent[] = [];
  const processed: RRIntervalRecord[] = [];

  if (rawRecords.length === 0) {
    return {
      processed: [],
      artifactEvents: [],
      quality: {
        totalReceivedRR: 0,
        validNNCount: 0,
        suspectCount: 0,
        artifactPercentage: 100,
        dropoutCount,
        usableDurationSeconds: 0,
        plannedDurationSeconds,
        completenessPercent: 0,
        qualityScore: 0,
        sufficientForConclusion: false,
        warnings: ["V analytické fázi nejsou žádné RR intervaly."],
      },
    };
  }

  // First pass: classify each RR interval transparently
  const flags: Array<{
    isArtifact: boolean;
    type: ArtifactType | null;
    reason: string | null;
    severity: "low" | "medium" | "high";
  }> = [];

  for (let i = 0; i < rawRecords.length; i++) {
    const rec = rawRecords[i]!;
    const prev = i > 0 ? rawRecords[i - 1]! : null;
    const next = i + 1 < rawRecords.length ? rawRecords[i + 1]! : null;
    const rr = rec.rrMilliseconds;

    // Respect explicit manual override first
    if (rec.manualOverride === "flagged") {
      flags.push({
        isArtifact: true,
        type: "manual",
        reason: "Ručně označeno uživatelem jako artefakt",
        severity: "medium",
      });
      continue;
    }
    if (rec.manualOverride === "cleared") {
      flags.push({
        isArtifact: false,
        type: null,
        reason: "Ručně schváleno uživatelem",
        severity: "low",
      });
      continue;
    }

    // 1. Physiological bounds
    if (rr < thresholds.minRrMs || rr > thresholds.maxRrMs) {
      flags.push({
        isArtifact: true,
        type: "out_of_bounds",
        reason: `Mimo fyziologický rozsah (${thresholds.minRrMs}–${thresholds.maxRrMs} ms): ${rr.toFixed(0)} ms`,
        severity: "high",
      });
      continue;
    }

    // 2. BLE timeline gap check
    if (prev !== null) {
      const dt = rec.timestampMs - prev.timestampMs;
      if (dt > rr * thresholds.bleGapMultiplier && dt > 2000) {
        flags.push({
          isArtifact: true,
          type: "ble_gap",
          reason: `Časový skok ${dt.toFixed(0)} ms ukazuje na výpadek BLE paketu`,
          severity: "high",
        });
        continue;
      }
    }

    // 3. Symmetric 4-neighbor median reference (i-2, i-1, i+1, i+2) so strong smooth RSA
    // waves are preserved AND an isolated spike never contaminates its clean neighbors.
    const neighbors: number[] = [];
    for (const offset of [-2, -1, 1, 2]) {
      const nb = rawRecords[i + offset];
      if (nb && nb.rrMilliseconds >= thresholds.minRrMs && nb.rrMilliseconds <= thresholds.maxRrMs) {
        neighbors.push(nb.rrMilliseconds);
      }
    }
    const localRef = neighbors.length > 0 ? median(neighbors) : rr;

    const relChangePct = localRef > 0 ? (Math.abs(rr - localRef) / localRef) * 100 : 0;

    if (rr > localRef * 1.75) {
      flags.push({
        isArtifact: true,
        type: "missed_beat",
        reason: `Možný chybějící tep (${rr.toFixed(0)} ms vs medián ${localRef.toFixed(0)} ms)`,
        severity: "high",
      });
      continue;
    }

    if (rr < localRef * 0.55) {
      flags.push({
        isArtifact: true,
        type: "double_beat",
        reason: `Možný zdvojený tep / falešná R-vlna (${rr.toFixed(0)} ms vs medián ${localRef.toFixed(0)} ms)`,
        severity: "high",
      });
      continue;
    }

    if (relChangePct > thresholds.maxSuddenChangePercent) {
      // Check if next interval shows compensatory pause (ectopic candidate)
      const isEctopic =
        next !== null &&
        ((rr < localRef && next.rrMilliseconds > localRef * 1.12) ||
          (rr > localRef && next.rrMilliseconds < localRef * 0.88));

      flags.push({
        isArtifact: true,
        type: isEctopic ? "ectopic_candidate" : "sudden_jump",
        reason: isEctopic
          ? `Podezření na extrasystolu (${relChangePct.toFixed(1)} % odchylka od lokálního mediánu)`
          : `Náhlá změna RR o ${relChangePct.toFixed(1)} % (limit ${thresholds.maxSuddenChangePercent} %)`,
        severity: relChangePct > thresholds.maxSuddenChangePercent * 1.6 ? "high" : "medium",
      });
      continue;
    }

    flags.push({ isArtifact: false, type: null, reason: null, severity: "low" });
  }

  // Second pass: linear interpolation for isolated artifacts (never aggressive smoothing)
  for (let i = 0; i < rawRecords.length; i++) {
    const rec = rawRecords[i]!;
    const flag = flags[i]!;

    if (!flag.isArtifact) {
      processed.push({
        ...rec,
        cleanedRR: rec.rrMilliseconds,
        artifactFlag: false,
        artifactType: null,
        correctionType: rec.manualOverride === "cleared" ? "manual_cleared" : "none",
        correctionReason: flag.reason,
      });
      continue;
    }

    // Find nearest clean neighbors within 2 beats for conservative interpolation
    let prevClean: number | null = null;
    for (let j = i - 1; j >= Math.max(0, i - 2); j--) {
      if (!flags[j]?.isArtifact) {
        prevClean = rawRecords[j]!.rrMilliseconds;
        break;
      }
    }
    let nextClean: number | null = null;
    for (let j = i + 1; j <= Math.min(rawRecords.length - 1, i + 2); j++) {
      if (!flags[j]?.isArtifact) {
        nextClean = rawRecords[j]!.rrMilliseconds;
        break;
      }
    }

    const cleanedRR =
      flag.type !== "ble_gap" && prevClean !== null && nextClean !== null
        ? (prevClean + nextClean) / 2
        : null;
    const canInterpolate = cleanedRR !== null;

    processed.push({
      ...rec,
      cleanedRR,
      artifactFlag: true,
      artifactType: flag.type,
      correctionType:
        rec.manualOverride === "flagged"
          ? "manual_flagged"
          : canInterpolate
            ? "interpolated"
            : "excluded",
      correctionReason: flag.reason,
    });

    artifactEvents.push({
      id: `art-${epochId}-${rec.sequenceNumber}`,
      epochId,
      rrSequenceNumber: rec.sequenceNumber,
      timestampMs: rec.timestampMs,
      artifactType: flag.type ?? "sudden_jump",
      severity: flag.severity,
      description: flag.reason ?? "Detekovaný artefakt",
    });
  }

  const totalReceivedRR = processed.length;
  const suspectCount = processed.filter((r) => r.artifactFlag).length;
  const validNNCount = totalReceivedRR - suspectCount;
  const artifactPercentage = totalReceivedRR > 0 ? (suspectCount / totalReceivedRR) * 100 : 100;

  const usableDurationSeconds =
    processed.reduce((sum, r) => sum + (r.cleanedRR ?? 0), 0) / 1000;
  const completenessPercent =
    plannedDurationSeconds > 0
      ? Math.min(100, (usableDurationSeconds / plannedDurationSeconds) * 100)
      : 0;

  // Transparent quality score 0..100
  const artifactPenalty = Math.min(60, artifactPercentage * 3.5);
  const completenessPenalty = Math.max(0, 100 - completenessPercent) * 0.7;
  const dropoutPenalty = Math.min(30, dropoutCount * 12);
  const qualityScore = Math.max(
    0,
    Math.min(100, Math.round(100 - artifactPenalty - completenessPenalty - dropoutPenalty)),
  );

  const warnings: string[] = [];
  if (artifactPercentage > 5) {
    warnings.push(`Vyšší podíl artefaktů (${artifactPercentage.toFixed(1)} %).`);
  }
  if (completenessPercent < 85) {
    warnings.push(`Neúplný záznam (${completenessPercent.toFixed(0)} % plánované délky).`);
  }
  if (dropoutCount > 0) {
    warnings.push(`Zaznamenány výpadky BLE spojení (${dropoutCount}×).`);
  }
  if (usableDurationSeconds < 60) {
    warnings.push(`Použitelná délka záznamu (${usableDurationSeconds.toFixed(0)} s) je příliš krátká.`);
  }

  const sufficientForConclusion =
    qualityScore >= 60 && artifactPercentage <= 15 && usableDurationSeconds >= 60;

  return {
    processed,
    artifactEvents,
    quality: {
      totalReceivedRR,
      validNNCount,
      suspectCount,
      artifactPercentage,
      dropoutCount,
      usableDurationSeconds,
      plannedDurationSeconds,
      completenessPercent,
      qualityScore,
      sufficientForConclusion,
      warnings,
    },
  };
}