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

/**
 * Computes one-sided Welch Power Spectral Density (ms^2/Hz) using Hann windows
 * with 50% overlap and zero-padded FFT for smooth frequency grid.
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

  // Choose segment length for Welch: up to 512 samples (128 s at 4 Hz), or full length if shorter
  const segLen = n >= 768 ? 512 : n >= 384 ? 256 : n;
  const step = Math.max(1, Math.floor(segLen / 2));
  // Zero-pad FFT to at least 1024 bins for fine peak localization
  const fftSize = Math.max(1024, nextPowerOfTwo(segLen));
  const numBins = fftSize / 2 + 1;
  const df = resamplingHz / fftSize;
  const trueResolutionHz = resamplingHz / segLen;

  // Hann window and window power normalization U
  const win = new Float64Array(segLen);
  let winPowerSum = 0;
  for (let i = 0; i < segLen; i++) {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (segLen - 1)));
    win[i] = w;
    winPowerSum += w * w;
  }

  const psdAccum = new Float64Array(numBins);
  let segmentCount = 0;
  const segmentPeakFreqs: number[] = [];

  for (let start = 0; start + segLen <= n; start += step) {
    const re = new Float64Array(fftSize);
    const im = new Float64Array(fftSize);
    for (let i = 0; i < segLen; i++) {
      re[i] = detrended[start + i]! * win[i]!;
    }
    fftRadix2(re, im);

    let segBestBin = 0;
    let segBestP = -1;

    for (let k = 0; k < numBins; k++) {
      const mag2 = re[k]! * re[k]! + im[k]! * im[k]!;
      let p = mag2 / (resamplingHz * winPowerSum);
      if (k > 0 && k < numBins - 1) p *= 2; // one-sided PSD
      psdAccum[k] = (psdAccum[k] ?? 0) + p;

      const f = k * df;
      if (f >= 0.04 && f <= 0.15 && p > segBestP) {
        segBestP = p;
        segBestBin = k;
      }
    }
    if (segBestBin > 0) {
      segmentPeakFreqs.push(segBestBin * df);
    }
    segmentCount += 1;
  }

  if (segmentCount === 0) {
    segmentCount = 1;
  }

  const psd: SpectralPoint[] = [];
  for (let k = 0; k < numBins; k++) {
    const f = k * df;
    if (f > 0.5) break;
    psd.push({
      frequencyHz: Number(f.toFixed(5)),
      powerMs2Hz: (psdAccum[k] ?? 0) / segmentCount,
    });
  }

  // Trapezoidal integration for LF (0.04-0.15 Hz) and HF (0.15-0.40 Hz)
  const integrateBand = (fLow: number, fHigh: number): number => {
    let area = 0;
    for (let i = 0; i < psd.length - 1; i++) {
      const p0 = psd[i]!;
      const p1 = psd[i + 1]!;
      if (p1.frequencyHz < fLow || p0.frequencyHz > fHigh) continue;
      const width = p1.frequencyHz - p0.frequencyHz;
      area += 0.5 * (p0.powerMs2Hz + p1.powerMs2Hz) * width;
    }
    return area;
  };

  const lfPowerMs2 = integrateBand(0.04, 0.15);
  const hfPowerMs2 = integrateBand(0.15, 0.4);
  const lfHfRatio = hfPowerMs2 > 0.001 ? lfPowerMs2 / hfPowerMs2 : null;

  // Locate dominant peak in LF band (0.04 - 0.15 Hz)
  const lfPoints = psd.filter((p) => p.frequencyHz >= 0.04 && p.frequencyHz <= 0.15);
  let peakIdx = 0;
  let peakPower = 0;
  for (let i = 0; i < lfPoints.length; i++) {
    if (lfPoints[i]!.powerMs2Hz > peakPower) {
      peakPower = lfPoints[i]!.powerMs2Hz;
      peakIdx = i;
    }
  }

  const dominantLfFrequencyHz = lfPoints[peakIdx]?.frequencyHz ?? 0;
  const dominantLfFrequencyBpm = dominantLfFrequencyHz * 60;

  // Peak prominence: ratio of dominant peak to median LF background power
  const sortedLfPowers = lfPoints.map((p) => p.powerMs2Hz).sort((a, b) => a - b);
  const medianLfPower = sortedLfPowers[Math.floor(sortedLfPowers.length / 2)] ?? 0;
  const spectralPeakProminence =
    medianLfPower > 0 ? peakPower / medianLfPower : peakPower > 0 ? 10 : 0;

  // Full Width at Half Maximum (FWHM) around dominant LF peak
  const halfMax = peakPower / 2;
  let leftFreq = dominantLfFrequencyHz;
  for (let i = peakIdx; i >= 0; i--) {
    leftFreq = lfPoints[i]!.frequencyHz;
    if (lfPoints[i]!.powerMs2Hz <= halfMax) break;
  }
  let rightFreq = dominantLfFrequencyHz;
  for (let i = peakIdx; i < lfPoints.length; i++) {
    rightFreq = lfPoints[i]!.frequencyHz;
    if (lfPoints[i]!.powerMs2Hz <= halfMax) break;
  }
  const peakWidthFwhmHz = Math.max(df, rightFreq - leftFreq);

  // Stability across Welch segments
  let frequencyStabilityScore = 75;
  if (segmentPeakFreqs.length >= 2) {
    const meanF = segmentPeakFreqs.reduce((s, v) => s + v, 0) / segmentPeakFreqs.length;
    const variance =
      segmentPeakFreqs.reduce((s, v) => s + (v - meanF) * (v - meanF), 0) /
      segmentPeakFreqs.length;
    const sdHz = Math.sqrt(variance);
    // 0 Hz SD -> 100, 0.025 Hz SD -> 0
    frequencyStabilityScore = Math.max(0, Math.min(100, Math.round(100 - (sdHz / 0.025) * 100)));
  }

  return {
    method: "welch_fft",
    resamplingHz,
    frequencyResolutionHz: Number(trueResolutionHz.toFixed(4)),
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
  };
}