import type { SpectralMetrics, SpectralPoint } from "@/lib/domain/types";

export interface TimedNNPoint {
  timeSec: number;
  rrMs: number;
}

/**
 * Resamples irregularly timed NN intervals onto a uniform grid (default 4 Hz)
 * using piecewise linear interpolation over actual beat timestamps.
 */
export function resampleUniformly(
  points: TimedNNPoint[],
  resamplingHz = 4,
): { samples: number[]; durationSec: number } {
  if (points.length < 4) {
    return { samples: [], durationSec: 0 };
  }

  const sorted = [...points].sort((a, b) => a.timeSec - b.timeSec);
  const tStart = sorted[0]!.timeSec;
  const tEnd = sorted[sorted.length - 1]!.timeSec;
  const durationSec = tEnd - tStart;

  if (durationSec <= 1) {
    return { samples: [], durationSec: 0 };
  }

  const dt = 1 / resamplingHz;
  const count = Math.floor(durationSec * resamplingHz) + 1;
  const samples: number[] = new Array(count);

  let j = 0;
  for (let i = 0; i < count; i++) {
    const t = tStart + i * dt;
    while (j < sorted.length - 2 && sorted[j + 1]!.timeSec < t) {
      j++;
    }
    const p0 = sorted[j]!;
    const p1 = sorted[Math.min(j + 1, sorted.length - 1)]!;
    const span = p1.timeSec - p0.timeSec;
    if (span <= 0) {
      samples[i] = p0.rrMs;
    } else {
      const alpha = Math.max(0, Math.min(1, (t - p0.timeSec) / span));
      samples[i] = p0.rrMs + alpha * (p1.rrMs - p0.rrMs);
    }
  }

  return { samples, durationSec };
}

/**
 * Removes linear trend (DC offset + linear slope) from uniformly sampled RR series.
 */
export function detrendLinear(samples: number[]): number[] {
  const n = samples.length;
  if (n < 2) return [...samples];

  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  for (let i = 0; i < n; i++) {
    const y = samples[i]!;
    sumX += i;
    sumY += y;
    sumXY += i * y;
    sumXX += i * i;
  }

  const denom = n * sumXX - sumX * sumX;
  const slope = denom !== 0 ? (n * sumXY - sumX * sumY) / denom : 0;
  const intercept = (sumY - slope * sumX) / n;

  return samples.map((y, i) => y - (intercept + slope * i));
}

/**
 * In-place iterative Cooley-Tukey Radix-2 FFT.
 * `re` and `im` must have length = power of 2.
 */
export function fftRadix2(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  if (n <= 1) return;

  // Bit-reversal permutation
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; (j & bit) !== 0; bit >>= 1) {
      j ^= bit;
    }
    j ^= bit;
    if (i < j) {
      const tmpRe = re[i]!;
      re[i] = re[j]!;
      re[j] = tmpRe;
      const tmpIm = im[i]!;
      im[i] = im[j]!;
      im[j] = tmpIm;
    }
  }

  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wlenRe = Math.cos(ang);
    const wlenIm = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      const half = len >> 1;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j]!;
        const uIm = im[i + j]!;
        const vRe = re[i + j + half]! * wRe - im[i + j + half]! * wIm;
        const vIm = re[i + j + half]! * wIm + im[i + j + half]! * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nextWRe = wRe * wlenRe - wIm * wlenIm;
        wIm = wRe * wlenIm + wIm * wlenRe;
        wRe = nextWRe;
      }
    }
  }
}

function nextPowerOfTwo(n: number): number {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
}

/** -3 dB main-lobe width of the Hann window, in FFT bins of the unpadded segment. */
const HANN_MAINLOBE_BINS = 1.44;
/** Spacing of the stored PSD curve; the internal grid is finer. */
const OUTPUT_GRID_FFT_SIZE = 1024;

/** One-sided PSD (ms^2/Hz) of one Hann-windowed, zero-padded segment. */
function hannPeriodogram(
  signal: number[],
  start: number,
  length: number,
  fftSize: number,
  samplingHz: number,
): Float64Array {
  const re = new Float64Array(fftSize);
  const im = new Float64Array(fftSize);
  let windowPower = 0;
  for (let i = 0; i < length; i++) {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (length - 1)));
    windowPower += w * w;
    re[i] = (signal[start + i] ?? 0) * w;
  }
  fftRadix2(re, im);
  const numBins = fftSize / 2 + 1;
  const psd = new Float64Array(numBins);
  for (let k = 0; k < numBins; k++) {
    const mag2 = (re[k] ?? 0) * (re[k] ?? 0) + (im[k] ?? 0) * (im[k] ?? 0);
    let p = mag2 / (samplingHz * windowPower);
    if (k > 0 && k < numBins - 1) p *= 2;
    psd[k] = p;
  }
  return psd;
}

/** Index of the strongest bin inside the LF band, or -1. */
function lfPeakBin(psd: Float64Array, df: number): number {
  let best = -1;
  let bestP = -1;
  for (let k = 0; k < psd.length; k++) {
    const f = k * df;
    if (f < 0.04) continue;
    if (f > 0.15) break;
    if ((psd[k] ?? 0) > bestP) {
      bestP = psd[k] ?? 0;
      best = k;
    }
  }
  return best;
}

/**
 * Computes the one-sided Power Spectral Density (ms^2/Hz) of the whole analysed stretch
 * as a single Hann-windowed periodogram (Welch's method with one full-length segment).
 *
 * Why one full-length segment: paced breathing produces one narrow, almost deterministic
 * line, so averaging several short segments buys little variance reduction and costs
 * resolution, which is set by the segment length alone. For a 120 s epoch the main lobe
 * narrows from 0.0225 Hz (64 s segments) to 0.012 Hz (0.72 breaths/min).
 *
 * Why Hann rather than Blackman-Harris: at equal length Blackman-Harris has a 1.9-bin
 * main lobe against Hann's 1.44, i.e. about 30 % worse resolution. Its -92 dB sidelobes
 * are not needed here, because Hann leakage (-31 dB, falling 18 dB/octave) already sits
 * well below the physiological background around the breathing line.
 *
 * The FFT is zero-padded to a fine grid and the peak is refined by parabolic
 * interpolation; this sharpens peak location, not resolution.
 */
export function computeWelchSpectralMetrics(
  nnPoints: TimedNNPoint[],
  resamplingHz = 4,
): SpectralMetrics {
  const limitations: string[] = [];
  const { samples, durationSec } = resampleUniformly(nnPoints, resamplingHz);

  if (samples.length < resamplingHz * 30) {
    limitations.push("Příliš krátký záznam (< 30 s) pro spektrální analýzu LF pásma.");
    return {
      method: "welch_fft",
      resamplingHz,
      frequencyResolutionHz: 0,
      analyzedDurationSeconds: durationSec,
      lfPowerMs2: 0,
      hfPowerMs2: 0,
      lfHfRatio: null,
      dominantLfFrequencyHz: 0,
      dominantLfFrequencyBpm: 0,
      dominantPeakPowerMs2Hz: 0,
      spectralPeakProminence: 0,
      peakWidthFwhmHz: 0,
      frequencyStabilityScore: 0,
      psd: [],
      limitations,
    };
  }

  if (durationSec < 120) {
    limitations.push(
      `Délka úseku (${durationSec.toFixed(0)} s) omezuje spektrální rozlišení v LF pásmu (doporučeno ≥ 120–180 s).`,
    );
  }

  const detrended = detrendLinear(samples);
  const n = detrended.length;

  const fftSize = Math.max(4096, nextPowerOfTwo(n) * 2);
  const df = resamplingHz / fftSize;
  const fine = hannPeriodogram(detrended, 0, n, fftSize, resamplingHz);
  const mainLobeWidthHz = (HANN_MAINLOBE_BINS * resamplingHz) / n;

  // Stored curve keeps the previous grid spacing so saved recordings do not grow.
  const decimation = Math.max(1, Math.round(fftSize / OUTPUT_GRID_FFT_SIZE));
  const psd: SpectralPoint[] = [];
  for (let k = 0; k < fine.length; k += decimation) {
    const f = k * df;
    if (f > 0.5) break;
    psd.push({ frequencyHz: Number(f.toFixed(5)), powerMs2Hz: fine[k] ?? 0 });
  }

  // Trapezoidal integration on the fine grid for LF (0.04-0.15 Hz) and HF (0.15-0.40 Hz)
  const integrateBand = (fLow: number, fHigh: number): number => {
    let area = 0;
    for (let k = 0; k < fine.length - 1; k++) {
      const f0 = k * df;
      const f1 = f0 + df;
      if (f1 < fLow) continue;
      if (f0 > fHigh) break;
      area += 0.5 * ((fine[k] ?? 0) + (fine[k + 1] ?? 0)) * df;
    }
    return area;
  };

  const lfPowerMs2 = integrateBand(0.04, 0.15);
  const hfPowerMs2 = integrateBand(0.15, 0.4);
  const lfHfRatio = hfPowerMs2 > 0.001 ? lfPowerMs2 / hfPowerMs2 : null;

  // Dominant LF peak, refined between bins with a parabola through the log power.
  const peakBin = lfPeakBin(fine, df);
  const peakPower = peakBin >= 0 ? (fine[peakBin] ?? 0) : 0;
  let dominantLfFrequencyHz = peakBin >= 0 ? peakBin * df : 0;
  if (peakBin > 0 && peakBin < fine.length - 1) {
    const a = fine[peakBin - 1] ?? 0;
    const c = fine[peakBin + 1] ?? 0;
    if (a > 0 && c > 0 && peakPower > a && peakPower > c) {
      const la = Math.log(a);
      const lb = Math.log(peakPower);
      const lc = Math.log(c);
      const curvature = la - 2 * lb + lc;
      if (curvature < 0) {
        dominantLfFrequencyHz += ((0.5 * (la - lc)) / curvature) * df;
      }
    }
  }
  const dominantLfFrequencyBpm = dominantLfFrequencyHz * 60;

  // Peak prominence: ratio of dominant peak to median LF background power
  const lfPowers: number[] = [];
  for (let k = 0; k < fine.length; k++) {
    const f = k * df;
    if (f < 0.04) continue;
    if (f > 0.15) break;
    lfPowers.push(fine[k] ?? 0);
  }
  lfPowers.sort((a, b) => a - b);
  const medianLfPower = lfPowers[Math.floor(lfPowers.length / 2)] ?? 0;
  const spectralPeakProminence =
    medianLfPower > 0 ? peakPower / medianLfPower : peakPower > 0 ? 10 : 0;

  // Full Width at Half Maximum (FWHM) around the dominant LF peak
  const halfMax = peakPower / 2;
  let left = Math.max(0, peakBin);
  while (left > 0 && (fine[left] ?? 0) > halfMax) left--;
  let right = Math.max(0, peakBin);
  while (right < fine.length - 1 && (fine[right] ?? 0) > halfMax) right++;
  const peakWidthFwhmHz = Math.max(df, (right - left) * df);

  // Stability over time: the LF peak of three half-length, half-overlapping windows.
  // This asks whether the rhythm stayed at one frequency, so coarser resolution is fine.
  let frequencyStabilityScore = 75;
  const subLen = Math.floor(n / 2);
  if (subLen >= resamplingHz * 40) {
    const subPeaks: number[] = [];
    for (const start of [0, Math.floor((n - subLen) / 2), n - subLen]) {
      const sub = hannPeriodogram(detrended, start, subLen, fftSize, resamplingHz);
      const bin = lfPeakBin(sub, df);
      if (bin > 0) subPeaks.push(bin * df);
    }
    if (subPeaks.length >= 2) {
      const meanF = subPeaks.reduce((s, v) => s + v, 0) / subPeaks.length;
      const variance =
        subPeaks.reduce((s, v) => s + (v - meanF) * (v - meanF), 0) / subPeaks.length;
      // 0 Hz SD -> 100, 0.025 Hz SD -> 0
      frequencyStabilityScore = Math.max(
        0,
        Math.min(100, Math.round(100 - (Math.sqrt(variance) / 0.025) * 100)),
      );
    }
  }

  return {
    method: "welch_fft",
    resamplingHz,
    frequencyResolutionHz: Number(mainLobeWidthHz.toFixed(4)),
    analyzedDurationSeconds: durationSec,
    lfPowerMs2,
    hfPowerMs2,
    lfHfRatio,
    dominantLfFrequencyHz,
    dominantLfFrequencyBpm,
    dominantPeakPowerMs2Hz: peakPower,
    spectralPeakProminence,
    peakWidthFwhmHz,
    frequencyStabilityScore,
    psd,
    limitations,
    windowType: "hann",
    segmentCount: 1,
    segmentLengthSeconds: n / resamplingHz,
  };
}
