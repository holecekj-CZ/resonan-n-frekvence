import {
  ANALYSIS_VERSION,
  DEFAULT_ARTIFACT_THRESHOLDS,
  DEFAULT_SCORING_WEIGHTS,
} from "@/lib/domain/types";
import type {
  AnalysisConfig,
  ArtifactEvent,
  EpochAnalysisResult,
  PhaseCoherenceMetrics,
  ResonanceEvaluation,
  RRIntervalRecord,
  SessionRecord,
} from "@/lib/domain/types";
import { processEpochArtifacts } from "@/lib/signal/artifacts";
import { computeWelchSpectralMetrics } from "@/lib/signal/spectral";
import { computeCyclePlan } from "@/lib/domain/pacer";
import { expandCleanBeats } from "@/lib/signal/series";
import { computeCycleOscillationMetrics, computeTimeDomainMetrics } from "./hrv";
import { computePhaseCoherence } from "./phase";

/** Spans of session time during which the user had the test (and the pacer) paused. */
function collectPauses(session: SessionRecord): Array<{ fromMs: number; toMs: number }> {
  const pauses: Array<{ fromMs: number; toMs: number }> = [];
  let openFrom: number | null = null;
  const events = [...session.connectionEvents].sort((a, b) => a.timestampMs - b.timestampMs);
  for (const ev of events) {
    if (ev.eventType === "paused" && openFrom === null) {
      openFrom = ev.timestampMs;
    } else if (ev.eventType === "resumed" && openFrom !== null) {
      pauses.push({ fromMs: openFrom, toMs: ev.timestampMs });
      openFrom = null;
    }
  }
  if (openFrom !== null) pauses.push({ fromMs: openFrom, toMs: Number.POSITIVE_INFINITY });
  return pauses;
}

function normalizeMinMax(values: number[], idx: number): number {
  if (values.length === 0) return 0;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const val = values[idx] ?? 0;
  if (max - min < 1e-9) {
    return val > 0 ? 1 : 0;
  }
  return Math.max(0, Math.min(1, (val - min) / (max - min)));
}

/**
 * Runs complete signal processing, HRV analysis, spectral PSD, and multi-criteria
 * candidate resonance frequency evaluation for a session.
 */
export function evaluateSessionResonance(
  session: SessionRecord,
  config: AnalysisConfig = session.analysisConfig,
): {
  updatedRR: RRIntervalRecord[];
  artifactEvents: ArtifactEvent[];
  evaluation: ResonanceEvaluation;
} {
  // Recordings saved by older versions lack the newer settings; they are evaluated with
  // the current defaults for those, so every recording goes through the same method.
  const thresholds = { ...DEFAULT_ARTIFACT_THRESHOLDS, ...config.thresholds };
  const weights = { ...DEFAULT_SCORING_WEIGHTS, ...config.weights };
  const pauses = collectPauses(session);

  const allUpdatedRR: RRIntervalRecord[] = [];
  const allArtifactEvents: ArtifactEvent[] = [];
  const rawEpochResults: Omit<EpochAnalysisResult, "compositeScore" | "normalizedCriteria">[] = [];

  // Preserve rest/non-epoch RR intervals untouched
  const epochIds = new Set(session.epochs.map((e) => e.id));
  for (const r of session.rrIntervals) {
    if (!epochIds.has(r.epochId)) {
      allUpdatedRR.push(r);
    }
  }

  for (const epoch of session.epochs) {
    const epochAllRR = session.rrIntervals
      .filter((r) => r.epochId === epoch.id)
      .sort((a, b) => a.sequenceNumber - b.sequenceNumber);

    // Separate adaptation vs analytical phase (keep adaptation stored, exclude from primary evaluation)
    const adaptationRR = epochAllRR.filter((r) => r.phaseType === "adaptation");
    const analysisRR = epochAllRR.filter((r) => r.phaseType === "analysis");

    const epochDropouts = session.connectionEvents.filter(
      (ev) =>
        ev.eventType === "disconnected" &&
        ev.timestampMs >= epoch.startTimestampMs &&
        (epoch.endTimestampMs === null || ev.timestampMs <= epoch.endTimestampMs),
    ).length;

    const processedAdaptation = processEpochArtifacts(
      adaptationRR,
      epoch.id,
      epoch.adaptationDurationSeconds,
      0,
      thresholds,
    );
    const processedAnalysis = processEpochArtifacts(
      analysisRR,
      epoch.id,
      epoch.analysisDurationSeconds,
      epochDropouts,
      thresholds,
    );

    allUpdatedRR.push(...processedAdaptation.processed, ...processedAnalysis.processed);
    allArtifactEvents.push(...processedAnalysis.artifactEvents);

    // One beat series for every metric, with rebuilt missed beats in their real places
    const timedNN = expandCleanBeats(processedAnalysis.processed);
    const validNN = timedNN.map((b) => b.rrMs);

    const timeDomain = computeTimeDomainMetrics(validNN);
    const oscillation = computeCycleOscillationMetrics(
      processedAnalysis.processed,
      epoch.breathingRateBpm,
    );
    const spectral = computeWelchSpectralMetrics(timedNN, config.resamplingHz);

    // Pacer timeline: the pacer starts an inhale at the epoch start and runs through
    // adaptation into analysis without a reset, standing still only during pauses.
    let phase: PhaseCoherenceMetrics | null = null;
    try {
      const plan = computeCyclePlan(
        epoch.breathingRateBpm,
        epoch.inhaleDurationSeconds,
        epoch.exhaleDurationSeconds,
        epoch.holdAfterInhaleSeconds,
        epoch.holdAfterExhaleSeconds,
      );
      phase = computePhaseCoherence(
        timedNN,
        { startMs: epoch.startTimestampMs, plan, pauses },
        config.resamplingHz,
      );
    } catch {
      phase = null;
    }

    // Re-check sufficiency with cycle count
    const quality = { ...processedAnalysis.quality, warnings: [...processedAnalysis.quality.warnings] };
    if (oscillation.validCycleCount < config.minValidCycles) {
      quality.warnings.push(
        `Nízký počet validních dechových cyklů (${oscillation.validCycleCount}, doporučeno ≥ ${config.minValidCycles}).`,
      );
      quality.sufficientForConclusion = false;
    }

    rawEpochResults.push({
      epochId: epoch.id,
      breathingRateBpm: epoch.breathingRateBpm,
      analyzedDurationSeconds: spectral.analyzedDurationSeconds || quality.usableDurationSeconds,
      quality,
      timeDomain,
      oscillation,
      spectral,
      phase,
    });
  }

  // Normalize criteria across epochs and compute transparent weighted composite score
  const totalWeight =
    weights.peakToTroughHr +
    weights.lfPower +
    weights.dominantLfPeak +
    weights.spectralProminence +
    weights.phaseCoherence +
    weights.phaseSynchrony +
    weights.oscillationRegularity +
    weights.cycleStability +
    weights.signalQuality +
    weights.validCycleAdequacy;
  const wScale = totalWeight > 0 ? 1 / totalWeight : 1;

  const amps = rawEpochResults.map((r) => r.oscillation.medianPeakToTroughHR);
  const lfs = rawEpochResults.map((r) => r.spectral.lfPowerMs2);
  const domPeaks = rawEpochResults.map((r) => r.spectral.dominantPeakPowerMs2Hz);
  const prominences = rawEpochResults.map((r) => r.spectral.spectralPeakProminence);

  const epochResults: EpochAnalysisResult[] = rawEpochResults.map((r, idx) => {
    const nAmp = normalizeMinMax(amps, idx);
    const nLf = normalizeMinMax(lfs, idx);
    const nDomPeak = normalizeMinMax(domPeaks, idx);
    const nProm = normalizeMinMax(prominences, idx);
    // Phase criteria are absolute (not min-max): coherence is already a 0..1 correlation.
    // Synchrony rewards a phase near 0 degrees and is scaled by coherence, because a
    // phase read from an incoherent signal carries no information.
    const nCoh = r.phase ? r.phase.coherence : 0;
    const nSync = r.phase
      ? r.phase.coherence * 0.5 * (1 + Math.cos((r.phase.phaseDegrees * Math.PI) / 180))
      : 0;
    const nReg = Math.max(0, Math.min(1, r.oscillation.regularityScore / 100));
    const nStab = Math.max(0, Math.min(1, 1 - r.oscillation.cvAmplitudePercent / 80));
    const nQual = Math.max(0, Math.min(1, r.quality.qualityScore / 100));
    const nCycles = Math.max(0, Math.min(1, r.oscillation.validCycleCount / 12));

    const score01 =
      (nAmp * weights.peakToTroughHr +
        nLf * weights.lfPower +
        nDomPeak * weights.dominantLfPeak +
        nProm * weights.spectralProminence +
        nCoh * weights.phaseCoherence +
        nSync * weights.phaseSynchrony +
        nReg * weights.oscillationRegularity +
        nStab * weights.cycleStability +
        nQual * weights.signalQuality +
        nCycles * weights.validCycleAdequacy) *
      wScale;

    return {
      ...r,
      compositeScore: Math.round(score01 * 1000) / 10,
      normalizedCriteria: {
        peakToTroughHr: Number(nAmp.toFixed(3)),
        lfPower: Number(nLf.toFixed(3)),
        dominantLfPeak: Number(nDomPeak.toFixed(3)),
        spectralProminence: Number(nProm.toFixed(3)),
        phaseCoherence: Number(nCoh.toFixed(3)),
        phaseSynchrony: Number(nSync.toFixed(3)),
        oscillationRegularity: Number(nReg.toFixed(3)),
        cycleStability: Number(nStab.toFixed(3)),
        signalQuality: Number(nQual.toFixed(3)),
        validCycleAdequacy: Number(nCycles.toFixed(3)),
      },
    };
  });

  // Only epochs with sufficient quality participate in the primary conclusion
  const validEpochs = epochResults
    .filter((e) => e.quality.sufficientForConclusion)
    .sort((a, b) => b.compositeScore - a.compositeScore);

  const warnings: string[] = [];
  const selectionReasons: string[] = [];

  if (session.isSimulated) {
    warnings.push("Tento záznam pochází ze simulátoru RR streamu — nejde o reálné fyziologické měření.");
  }

  // Detect significantly unequal epoch analytical durations
  const durations = epochResults.map((e) => e.analyzedDurationSeconds).filter((d) => d > 0);
  let unequalEpochLengthsDetected = false;
  if (durations.length >= 2) {
    const minD = Math.min(...durations);
    const maxD = Math.max(...durations);
    if (minD > 0 && maxD / minD >= 1.5) {
      unequalEpochLengthsDetected = true;
      warnings.push(
        `Analyzované epochy mají výrazně rozdílné délky (${minD.toFixed(0)} s vs ${maxD.toFixed(0)} s). Spektrální výkon (LF power) a frekvenční rozlišení nejsou přímo srovnatelné bez uvážení délky úseku.`,
      );
    }
  }

  const excludedCount = epochResults.length - validEpochs.length;
  if (excludedCount > 0) {
    warnings.push(
      `${excludedCount} z ${epochResults.length} epoch bylo vyřazeno z hlavního závěru pro nízkou kvalitu záznamu nebo nízký počet validních cyklů.`,
    );
  }

  if (validEpochs.length === 0) {
    warnings.push(
      "Žádná epocha nesplnila kritéria dostatečné kvality a délky. Opakujte měření nebo prodlužte analytickou fázi.",
    );
    return {
      updatedRR: allUpdatedRR.sort((a, b) => a.sequenceNumber - b.sequenceNumber),
      artifactEvents: allArtifactEvents,
      evaluation: {
        candidateFrequencyBpm: null,
        candidateEpochId: null,
        runnerUpFrequencyBpm: null,
        runnerUpEpochId: null,
        confidence: "insufficient",
        uncertaintyBpm: null,
        selectionReasons: [],
        warnings,
        epochResults,
        weightsUsed: weights,
        unequalEpochLengthsDetected,
        edgeOfRangeWarning: null,
        analysisVersion: ANALYSIS_VERSION,
      },
    };
  }

  const best = validEpochs[0]!;
  const runnerUp = validEpochs[1] ?? null;

  // Check if candidate frequency lies at the lower or upper boundary of tested range
  const testedFreqs = epochResults.map((e) => e.breathingRateBpm).sort((a, b) => a - b);
  let edgeOfRangeWarning: "lower" | "upper" | null = null;
  if (testedFreqs.length >= 2) {
    if (Math.abs(best.breathingRateBpm - testedFreqs[0]!) < 1e-6) {
      edgeOfRangeWarning = "lower";
      warnings.push(
        `Nejlépe hodnocená frekvence (${best.breathingRateBpm.toFixed(2)} BPM) leží na dolním okraji testovaného rozsahu — skutečné individuální optimum může být nižší.`,
      );
    } else if (Math.abs(best.breathingRateBpm - testedFreqs[testedFreqs.length - 1]!) < 1e-6) {
      edgeOfRangeWarning = "upper";
      warnings.push(
        `Nejlépe hodnocená frekvence (${best.breathingRateBpm.toFixed(2)} BPM) leží na horním okraji testovaného rozsahu — skutečné individuální optimum může být vyšší.`,
      );
    }
  }

  // Estimate confidence & uncertainty
  const scoreMargin = runnerUp ? best.compositeScore - runnerUp.compositeScore : 0;
  let confidence: ResonanceEvaluation["confidence"] = "medium";
  let uncertaintyBpm = 0.25;

  if (validEpochs.length === 1) {
    confidence = "low";
    uncertaintyBpm = 0.5;
    warnings.push("Vyhodnocena pouze 1 validní epocha — pro srovnání otestujte více dechových frekvencí.");
  } else if (
    scoreMargin >= 10 &&
    best.quality.qualityScore >= 85 &&
    best.oscillation.validCycleCount >= 10 &&
    !unequalEpochLengthsDetected &&
    edgeOfRangeWarning === null
  ) {
    confidence = "high";
    uncertaintyBpm = 0.15;
  } else if (scoreMargin < 4 || best.quality.qualityScore < 72 || unequalEpochLengthsDetected) {
    confidence = "low";
    uncertaintyBpm = 0.4;
    if (scoreMargin < 4 && runnerUp) {
      warnings.push(
        `Rozdíl mezi 1. (${best.breathingRateBpm.toFixed(2)} BPM) a 2. (${runnerUp.breathingRateBpm.toFixed(2)} BPM) frekvencí je malý (${scoreMargin.toFixed(1)} b.) — doporučeno opakované ověření.`,
      );
    }
  } else {
    confidence = "medium";
    uncertaintyBpm = 0.25;
  }

  selectionReasons.push(
    `Nejvyšší kompozitní skóre (${best.compositeScore.toFixed(1)} / 100) v rámci validních epoch.`,
  );
  selectionReasons.push(
    `Medián peak-to-trough amplitudy HR: ${best.oscillation.medianPeakToTroughHR.toFixed(1)} BPM (pravidelnost ${best.oscillation.regularityScore} %).`,
  );
  selectionReasons.push(
    `LF power (0,04–0,15 Hz): ${best.spectral.lfPowerMs2.toFixed(0)} ms² s dominantním vrcholem na ${best.spectral.dominantLfFrequencyHz.toFixed(3)} Hz (${best.spectral.dominantLfFrequencyBpm.toFixed(2)} BPM).`,
  );
  if (best.phase && best.phase.analyzedSeconds > 0) {
    selectionReasons.push(
      `Fázová koherence s pacerem: ${best.phase.coherence.toFixed(2)}, tep ${best.phase.lagSeconds >= 0 ? "za pacerem" : "před pacerem"} o ${Math.abs(best.phase.lagSeconds).toFixed(1)} s (${best.phase.phaseDegrees.toFixed(0)}°).`,
    );
  }
  selectionReasons.push(
    `Kvalita signálu ${best.quality.qualityScore} % (${best.oscillation.validCycleCount} validních cyklů, ${best.quality.artifactPercentage.toFixed(1)} % artefaktů).`,
  );

  return {
    updatedRR: allUpdatedRR.sort((a, b) => a.sequenceNumber - b.sequenceNumber),
    artifactEvents: allArtifactEvents,
    evaluation: {
      candidateFrequencyBpm: best.breathingRateBpm,
      candidateEpochId: best.epochId,
      runnerUpFrequencyBpm: runnerUp?.breathingRateBpm ?? null,
      runnerUpEpochId: runnerUp?.epochId ?? null,
      confidence,
      uncertaintyBpm,
      selectionReasons,
      warnings,
      epochResults,
      weightsUsed: weights,
      unequalEpochLengthsDetected,
      edgeOfRangeWarning,
      analysisVersion: ANALYSIS_VERSION,
    },
  };
}
