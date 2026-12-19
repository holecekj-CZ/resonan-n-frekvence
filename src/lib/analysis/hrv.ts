import type {
  CycleOscillationDetail,
  OscillationMetrics,
  RRIntervalRecord,
  TimeDomainMetrics,
} from "@/lib/domain/types";
import { expandCleanBeats, movingAverage } from "@/lib/signal/series";
import { resampleUniformly } from "@/lib/signal/spectral";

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

const EMPTY_OSCILLATION: OscillationMetrics = {
  meanPeakToTroughHR: 0,
  medianPeakToTroughHR: 0,
  stdAmplitudeHR: 0,
  cvAmplitudePercent: 0,
  validCycleCount: 0,
  totalCycleCount: 0,
  regularityScore: 0,
  cycles: [],
  method: "extrema",
};

const OSCILLATION_SAMPLING_HZ = 4;
/** A real peak must be the highest point within this share of a breathing cycle on each side. */
const PEAK_SEARCH_HALF_WINDOW = 0.35;
/** A cycle counts as breathing-locked when its peak-to-peak time is within this share of the pacer cycle. */
const PERIOD_TOLERANCE = 0.3;
/** Longest stretch without a usable beat a cycle may contain. */
const MAX_BEAT_GAP_SECONDS = 3;

function extremeNear(
  values: number[],
  center: number,
  radius: number,
  pick: (a: number, b: number) => number,
): number {
  let result = values[center] ?? 0;
  const from = Math.max(0, center - radius);
  const to = Math.min(values.length - 1, center + radius);
  for (let i = from; i <= to; i++) result = pick(result, values[i] ?? result);
  return result;
}

/**
 * Cycle-by-cycle HR peak-to-trough amplitude from the real heart-rate extrema.
 *
 * Heart rate is put on a uniform 4 Hz grid. Peaks are located on a copy smoothed over a
 * quarter of the breathing cycle (so beat-to-beat noise cannot create false peaks), each
 * peak being the highest point within +-35 % of a cycle. The trough is the lowest point
 * between two neighbouring peaks. Amplitudes are then read from the nearly unsmoothed
 * signal around those locations, so smoothing does not shrink them.
 *
 * Unlike fixed pacer-length windows, this is independent of where the heart-rate wave
 * sits relative to the pacer, so an extremum can never be cut in half by a window edge.
 * A cycle is valid only when its peak-to-peak time matches the pacer cycle within 30 %,
 * i.e. the oscillation really runs at the breathing rate.
 */
export function computeCycleOscillationMetrics(
  records: RRIntervalRecord[],
  breathingRateBpm: number,
): OscillationMetrics {
  const beats = expandCleanBeats(records).sort((a, b) => a.timeSec - b.timeSec);
  if (beats.length < 4 || breathingRateBpm <= 0) return { ...EMPTY_OSCILLATION };

  const fs = OSCILLATION_SAMPLING_HZ;
  const cycleSec = 60 / breathingRateBpm;
  const { samples, durationSec } = resampleUniformly(beats, fs);
  if (samples.length < 4) return { ...EMPTY_OSCILLATION };

  const hr = samples.map((rr) => (rr > 0 ? 60000 / rr : 0));
  const amplitudeSignal = movingAverage(hr, 3);
  const locator = movingAverage(hr, Math.max(3, Math.round((cycleSec / 4) * fs)));

  const halfWindow = Math.max(2, Math.round(PEAK_SEARCH_HALF_WINDOW * cycleSec * fs));
  const peaks: number[] = [];
  for (let i = 1; i < locator.length - 1; i++) {
    const v = locator[i] ?? 0;
    if (!(v > (locator[i - 1] ?? v) && v >= (locator[i + 1] ?? v))) continue;
    let isWindowMax = true;
    const from = Math.max(0, i - halfWindow);
    const to = Math.min(locator.length - 1, i + halfWindow);
    for (let j = from; j <= to; j++) {
      const other = locator[j] ?? v;
      if (other > v || (other === v && j < i)) {
        isWindowMax = false;
        break;
      }
    }
    if (isWindowMax) peaks.push(i);
  }

  const expectedCycles = Math.max(1, Math.floor(durationSec / cycleSec));
  const refineRadius = Math.max(1, Math.round(0.15 * cycleSec * fs));
  const firstBeatSec = beats[0]?.timeSec ?? 0;
  const cycles: CycleOscillationDetail[] = [];

  for (let c = 0; c + 1 < peaks.length; c++) {
    const p1 = peaks[c] ?? 0;
    const p2 = peaks[c + 1] ?? 0;
    let trough = p1;
    for (let i = p1; i <= p2; i++) {
      if ((locator[i] ?? 0) < (locator[trough] ?? 0)) trough = i;
    }

    const maxHR =
      (extremeNear(amplitudeSignal, p1, refineRadius, Math.max) +
        extremeNear(amplitudeSignal, p2, refineRadius, Math.max)) /
      2;
    const minHR = extremeNear(amplitudeSignal, trough, refineRadius, Math.min);
    const periodSeconds = (p2 - p1) / fs;

    // Beats inside the cycle and the longest hole between them (excluded data leaves holes).
    const startSec = firstBeatSec + p1 / fs;
    const endSec = firstBeatSec + p2 / fs;
    let sampleCount = 0;
    let longestGapSec = 0;
    let previousSec = startSec;
    for (const b of beats) {
      if (b.timeSec < startSec) continue;
      if (b.timeSec > endSec) break;
      sampleCount += 1;
      longestGapSec = Math.max(longestGapSec, b.timeSec - previousSec);
      previousSec = b.timeSec;
    }
    longestGapSec = Math.max(longestGapSec, endSec - previousSec);

    const valid =
      Math.abs(periodSeconds - cycleSec) <= PERIOD_TOLERANCE * cycleSec &&
      sampleCount >= 4 &&
      longestGapSec <= MAX_BEAT_GAP_SECONDS;

    cycles.push({
      cycleIndex: c,
      minHR,
      maxHR,
      amplitudeHR: Math.max(0, maxHR - minHR),
      sampleCount,
      valid,
      peakTimeSec: p1 / fs,
      troughTimeSec: trough / fs,
      periodSeconds,
    });
  }

  const totalCycles = Math.max(expectedCycles, cycles.length);
  const validAmps = cycles.filter((c) => c.valid).map((c) => c.amplitudeHR);
  const validCycleCount = validAmps.length;

  if (validCycleCount === 0) {
    return { ...EMPTY_OSCILLATION, totalCycleCount: totalCycles, cycles };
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
  const validFrac = Math.min(1, validCycleCount / totalCycles);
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
    method: "extrema",
  };
}
