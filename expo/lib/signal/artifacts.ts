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

/** Linear-interpolated quantile of an ascending-sorted list. */
function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const a = sorted[lo] ?? 0;
  const b = sorted[hi] ?? a;
  return a + (b - a) * (pos - lo);
}

/** Beats on each side used to judge how strongly RR is swinging locally. */
const SWING_WINDOW_BEATS = 10;
/** Local swing (P90-P10 as % of the median) at which the jump limit starts / stops rising. */
const SWING_RELAX_START_PCT = 15;
const SWING_RELAX_FULL_PCT = 30;
/** Most beats one over-long interval may be rebuilt into. */
const MAX_MISSED_BEAT_SPLIT = 3;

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
    /** Missed beat only: how many real beats the interval most plausibly spans. */
    splitCount?: number;
  }> = [];

  const inBounds = (v: number) => v >= thresholds.minRrMs && v <= thresholds.maxRrMs;
  const baseJumpLimit = thresholds.maxSuddenChangePercent;
  const maxJumpLimit = Math.max(
    baseJumpLimit,
    thresholds.adaptiveJumpMaxPercent ?? baseJumpLimit,
  );

  /**
   * Sudden-change limit for beat i. It stays at the base value unless two things hold:
   * (1) RR is swinging strongly around this beat (robust P90-P10 spread, so single spikes
   *     do not count), and
   * (2) the beat fits a smooth wave: it lies between its neighbours, or it is a turning
   *     point that both flanks were already approaching. A premature beat or a spike
   *     jumps out of flat or opposing neighbours and fails this test.
   * Then the limit rises linearly with the swing up to `adaptiveJumpMaxPercent`.
   */
  const jumpLimitFor = (i: number): number => {
    if (maxJumpLimit <= baseJumpLimit) return baseJumpLimit;
    const at = (k: number): number | null => {
      const v = rawRecords[k]?.rrMilliseconds;
      return v !== undefined && inBounds(v) ? v : null;
    };
    const rr = at(i);
    const p1 = at(i - 1);
    const n1 = at(i + 1);
    if (rr === null || p1 === null || n1 === null) return baseJumpLimit;

    const monotonic = (p1 <= rr && rr <= n1) || (p1 >= rr && rr >= n1);
    let fitsWave = monotonic;
    if (!monotonic) {
      const p2 = at(i - 2);
      const n2 = at(i + 2);
      if (p2 !== null && n2 !== null) {
        const dir = rr > p1 ? 1 : -1; // +1 = local maximum of RR, -1 = local minimum
        const leftStep = (p1 - p2) * dir;
        const rightStep = (n1 - n2) * dir;
        fitsWave =
          leftStep >= 0.25 * Math.abs(rr - p1) && rightStep >= 0.25 * Math.abs(rr - n1);
      }
    }
    if (!fitsWave) return baseJumpLimit;

    const around: number[] = [];
    for (let k = i - SWING_WINDOW_BEATS; k <= i + SWING_WINDOW_BEATS; k++) {
      if (k === i) continue;
      const v = at(k);
      if (v !== null) around.push(v);
    }
    if (around.length < 6) return baseJumpLimit;
    around.sort((a, b) => a - b);
    const mid = quantile(around, 0.5);
    if (mid <= 0) return baseJumpLimit;
    const swingPct = ((quantile(around, 0.9) - quantile(around, 0.1)) / mid) * 100;
    const share = Math.max(
      0,
      Math.min(1, (swingPct - SWING_RELAX_START_PCT) / (SWING_RELAX_FULL_PCT - SWING_RELAX_START_PCT)),
    );
    return baseJumpLimit + (maxJumpLimit - baseJumpLimit) * share;
  };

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

    // Symmetric 4-neighbor median reference (i-2, i-1, i+1, i+2) so strong smooth RSA
    // waves are preserved AND an isolated spike never contaminates its clean neighbors.
    const neighbors: number[] = [];
    for (const offset of [-2, -1, 1, 2]) {
      const nb = rawRecords[i + offset];
      if (nb && inBounds(nb.rrMilliseconds)) neighbors.push(nb.rrMilliseconds);
    }
    const localRef = neighbors.length > 0 ? median(neighbors) : rr;
    // How many normal beats the interval spans; 2 or 3 means beats the strap did not detect.
    const beatMultiple = neighbors.length > 0 && localRef > 0 ? Math.round(rr / localRef) : 1;
    const isBleGap =
      prev !== null &&
      rec.timestampMs - prev.timestampMs > rr * thresholds.bleGapMultiplier &&
      rec.timestampMs - prev.timestampMs > 2000;
    const missedBeatFlag = (splitCount: number | undefined) => ({
      isArtifact: true,
      type: "missed_beat" as const,
      reason:
        splitCount !== undefined
          ? `Chybějící tep: ${rr.toFixed(0)} ms ≈ ${splitCount}× medián ${localRef.toFixed(0)} ms, rozděleno na ${splitCount} stahy po ${(rr / splitCount).toFixed(0)} ms`
          : `Možný chybějící tep (${rr.toFixed(0)} ms vs medián ${localRef.toFixed(0)} ms)`,
      severity: "high" as const,
      ...(splitCount !== undefined ? { splitCount } : {}),
    });

    // 1. Physiological bounds
    if (rr < thresholds.minRrMs || rr > thresholds.maxRrMs) {
      // At a slow pulse a missed beat exceeds the upper bound; it is still a missed beat.
      if (
        rr > thresholds.maxRrMs &&
        !isBleGap &&
        beatMultiple >= 2 &&
        beatMultiple <= MAX_MISSED_BEAT_SPLIT
      ) {
        flags.push(missedBeatFlag(beatMultiple));
        continue;
      }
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

    // 3. Deviation from the local median reference
    const relChangePct = localRef > 0 ? (Math.abs(rr - localRef) / localRef) * 100 : 0;

    if (rr > localRef * 1.75) {
      flags.push(
        missedBeatFlag(
          beatMultiple >= 2 && beatMultiple <= MAX_MISSED_BEAT_SPLIT ? beatMultiple : undefined,
        ),
      );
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

    const jumpLimit = jumpLimitFor(i);
    if (relChangePct > jumpLimit) {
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
          : `Náhlá změna RR o ${relChangePct.toFixed(1)} % (limit ${jumpLimit.toFixed(0)} %)`,
        severity: relChangePct > jumpLimit * 1.6 ? "high" : "medium",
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
      const { splitCount: _stale, ...cleanRec } = rec;
      processed.push({
        ...cleanRec,
        cleanedRR: rec.rrMilliseconds,
        artifactFlag: false,
        artifactType: null,
        correctionType: rec.manualOverride === "cleared" ? "manual_cleared" : "none",
        correctionReason: flag.reason,
      });
      continue;
    }

    // A missed beat is rebuilt as equal beats that together keep the measured duration,
    // instead of being replaced by one beat (which would shorten the time axis).
    if (flag.splitCount !== undefined && rec.manualOverride !== "flagged") {
      processed.push({
        ...rec,
        cleanedRR: rec.rrMilliseconds / flag.splitCount,
        splitCount: flag.splitCount,
        artifactFlag: true,
        artifactType: flag.type,
        correctionType: "split",
        correctionReason: flag.reason,
      });
      artifactEvents.push({
        id: `art-${epochId}-${rec.sequenceNumber}`,
        epochId,
        rrSequenceNumber: rec.sequenceNumber,
        timestampMs: rec.timestampMs,
        artifactType: flag.type ?? "missed_beat",
        severity: flag.severity,
        description: flag.reason ?? "Detekovaný artefakt",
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

    const { splitCount: _staleSplit, ...recWithoutSplit } = rec;
    processed.push({
      ...recWithoutSplit,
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
    processed.reduce((sum, r) => sum + (r.cleanedRR ?? 0) * (r.splitCount ?? 1), 0) / 1000;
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