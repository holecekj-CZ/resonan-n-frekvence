import type {
  CycleOscillationDetail,
  OscillationMetrics,
  RRIntervalRecord,
  TimeDomainMetrics,
} from "@/lib/domain/types";

function computeMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? 0;
  return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

/**
 * Computes standard time-domain HRV metrics on valid NN intervals (in milliseconds).
 */
export function computeTimeDomainMetrics(nnIntervalsMs: number[]): TimeDomainMetrics {
  if (nnIntervalsMs.length === 0) {
    return {
      meanRR: 0,
      meanHR: 0,
      minHR: 0,
      maxHR: 0,
      sdnn: 0,
      rmssd: 0,
    };
  }

  const n = nnIntervalsMs.length;
  const meanRR = nnIntervalsMs.reduce((sum, v) => sum + v, 0) / n;

  const hrs = nnIntervalsMs.map((rr) => (rr > 0 ? 60000 / rr : 0)).filter((hr) => hr > 0);
  const meanHR = hrs.length > 0 ? hrs.reduce((s, v) => s + v, 0) / hrs.length : 0;
  const minHR = hrs.length > 0 ? Math.min(...hrs) : 0;
  const maxHR = hrs.length > 0 ? Math.max(...hrs) : 0;

  let sdnn = 0;
  if (n > 1) {
    const variance =
      nnIntervalsMs.reduce((sum, v) => sum + (v - meanRR) * (v - meanRR), 0) / (n - 1);
    sdnn = Math.sqrt(variance);
  }

  let rmssd = 0;
  if (n > 1) {
    let sumSqDiff = 0;
    for (let i = 1; i < n; i++) {
      const diff = nnIntervalsMs[i]! - nnIntervalsMs[i - 1]!;
      sumSqDiff += diff * diff;
    }
    rmssd = Math.sqrt(sumSqDiff / (n - 1));
  }

  return {
    meanRR,
    meanHR,
    minHR,
    maxHR,
    sdnn,
    rmssd,
  };
}

/**
 * Computes cycle-by-cycle HR peak-to-trough oscillation amplitude aligned to the pacer's
 * nominal breathing cycle duration (60 / breathingRateBpm).
 * Note: Without a respiratory belt, cycle boundaries are pacer-derived, not directly measured respiration.
 */
export function computeCycleOscillationMetrics(
  records: RRIntervalRecord[],
  breathingRateBpm: number,
): OscillationMetrics {
  const validRecords = records.filter((r) => r.cleanedRR !== null && r.cleanedRR > 0);
  if (validRecords.length < 4 || breathingRateBpm <= 0) {
    return {
      meanPeakToTroughHR: 0,
      medianPeakToTroughHR: 0,
      stdAmplitudeHR: 0,
      cvAmplitudePercent: 0,
      validCycleCount: 0,
      totalCycleCount: 0,
      regularityScore: 0,
      cycles: [],
    };
  }

  const cycleDurationMs = (60 / breathingRateBpm) * 1000;
  const startMs = validRecords[0]!.timestampMs;
  const endMs = validRecords[validRecords.length - 1]!.timestampMs;
  const totalCycles = Math.max(1, Math.floor((endMs - startMs) / cycleDurationMs));

  const cycles: CycleOscillationDetail[] = [];

  for (let c = 0; c < totalCycles; c++) {
    const cStart = startMs + c * cycleDurationMs;
    const cEnd = cStart + cycleDurationMs;
    const inCycle = validRecords.filter((r) => r.timestampMs >= cStart && r.timestampMs < cEnd);

    // Require at least 4 clean beats per cycle to avoid truncated-cycle artifacts
    if (inCycle.length < 4) {
      cycles.push({
        cycleIndex: c,
        minHR: 0,
        maxHR: 0,
        amplitudeHR: 0,
        sampleCount: inCycle.length,
        valid: false,
      });
      continue;
    }

    const hrs = inCycle.map((r) => 60000 / r.cleanedRR!);
    const minHR = Math.min(...hrs);
    const maxHR = Math.max(...hrs);
    const amplitudeHR = Math.max(0, maxHR - minHR);

    cycles.push({
      cycleIndex: c,
      minHR,
      maxHR,
      amplitudeHR,
      sampleCount: inCycle.length,
      valid: true,
    });
  }

  const validAmps = cycles.filter((c) => c.valid).map((c) => c.amplitudeHR);
  const validCycleCount = validAmps.length;

  if (validCycleCount === 0) {
    return {
      meanPeakToTroughHR: 0,
      medianPeakToTroughHR: 0,
      stdAmplitudeHR: 0,
      cvAmplitudePercent: 0,
      validCycleCount: 0,
      totalCycleCount: totalCycles,
      regularityScore: 0,
      cycles,
    };
  }

  const meanAmp = validAmps.reduce((s, v) => s + v, 0) / validCycleCount;
  const medianAmp = computeMedian(validAmps);

  let stdAmp = 0;
  if (validCycleCount > 1) {
    const variance =
      validAmps.reduce((s, v) => s + (v - meanAmp) * (v - meanAmp), 0) / (validCycleCount - 1);
    stdAmp = Math.sqrt(variance);
  }

  const cvAmplitudePercent = meanAmp > 0.01 ? (stdAmp / meanAmp) * 100 : 100;

  // Regularity score: combines low amplitude CV with fraction of valid cycles
  const cvFactor = Math.max(0, Math.min(1, 1 - cvAmplitudePercent / 75));
  const validFrac = totalCycles > 0 ? validCycleCount / totalCycles : 0;
  const regularityScore = Math.round((cvFactor * 0.75 + validFrac * 0.25) * 100);

  return {
    meanPeakToTroughHR: meanAmp,
    medianPeakToTroughHR: medianAmp,
    stdAmplitudeHR: stdAmp,
    cvAmplitudePercent,
    validCycleCount,
    totalCycleCount: totalCycles,
    regularityScore,
    cycles,
  };
}