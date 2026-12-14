import type { SimulatorSettings } from "@/lib/domain/types";
import { millisecondsToRr1024, rr1024ToMilliseconds } from "./bleParser";

export const DEFAULT_SIMULATOR_SETTINGS: SimulatorSettings = {
  baselineHrBpm: 62,
  trueResonanceBpm: 4.5,
  maxRsaAmplitudeBpm: 16,
  noiseLevelMs: 12,
  artifactProbability: 0.01,
  dropoutProbability: 0,
  hrDriftBpmPerMin: 0.2,
  activeBreathingBpm: 5.0,
};

/**
 * Deterministic-capable Gaussian random helper (Box-Muller).
 */
export function gaussianRandom(rng: () => number = Math.random): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

/**
 * Computes physiological resonance gain (0.25..1.0) for a given breathing rate
 * relative to the simulated individual's true resonance frequency.
 */
export function computeResonanceGain(breathingBpm: number, trueResonanceBpm: number): number {
  const sigma = 1.05; // BPM bandwidth of resonance peak
  const diff = breathingBpm - trueResonanceBpm;
  const peak = Math.exp(-(diff * diff) / (2 * sigma * sigma));
  return 0.28 + 0.72 * peak;
}

export interface SimulatedBeat {
  rawRR1024: number;
  rrMs: number;
  hrBpm: number;
  timestampMs: number;
  isInjectedArtifact: boolean;
  isDropoutRecovery: boolean;
}

/**
 * Generates a single physiologically realistic simulated RR interval at `elapsedMs`.
 */
export function generateSimulatedBeat(
  elapsedMs: number,
  settings: SimulatorSettings,
  rng: () => number = Math.random,
): SimulatedBeat {
  const elapsedSec = elapsedMs / 1000;
  const freqHz = settings.activeBreathingBpm / 60;
  const gain = computeResonanceGain(settings.activeBreathingBpm, settings.trueResonanceBpm);
  const halfAmplitudeHr = (settings.maxRsaAmplitudeBpm * gain) / 2;

  // Sinusoidal HR oscillation locked to breathing rate + slight drift
  const driftHr = (settings.hrDriftBpmPerMin * elapsedSec) / 60;
  const instantHr = Math.max(
    38,
    Math.min(
      170,
      settings.baselineHrBpm + driftHr + halfAmplitudeHr * Math.sin(2 * Math.PI * freqHz * elapsedSec),
    ),
  );

  let rrMs = 60000 / instantHr + gaussianRandom(rng) * settings.noiseLevelMs;
  let isInjectedArtifact = false;

  if (settings.artifactProbability > 0 && rng() < settings.artifactProbability) {
    isInjectedArtifact = true;
    const mode = rng();
    if (mode < 0.45) {
      // Premature/ectopic beat
      rrMs = rrMs * 0.68;
    } else if (mode < 0.8) {
      // Compensatory pause / missed beat
      rrMs = rrMs * 1.62;
    } else {
      // Physiological out-of-bounds spike
      rrMs = 240;
    }
  }

  rrMs = Math.max(200, Math.min(2600, rrMs));
  const rawRR1024 = millisecondsToRr1024(rrMs);
  const quantizedMs = rr1024ToMilliseconds(rawRR1024);

  return {
    rawRR1024,
    rrMs: quantizedMs,
    hrBpm: Math.round(60000 / quantizedMs),
    timestampMs: elapsedMs + quantizedMs,
    isInjectedArtifact,
    isDropoutRecovery: false,
  };
}

/**
 * Generates a full synthetic epoch of RR intervals for unit testing or offline validation.
 */
export function generateSyntheticRrSeries(options: {
  durationSeconds: number;
  breathingRateBpm: number;
  baselineHrBpm?: number;
  rsaPeakToTroughHrBpm?: number;
  noiseLevelMs?: number;
  artifactIndices?: number[];
  seed?: number;
}): { timestampMs: number; rrMs: number; rawRR1024: number }[] {
  const baselineHr = options.baselineHrBpm ?? 65;
  const amplitude = options.rsaPeakToTroughHrBpm ?? 14;
  const noise = options.noiseLevelMs ?? 3;
  const artifactSet = new Set(options.artifactIndices ?? []);

  // Simple seeded PRNG (Mulberry32) for deterministic tests
  let state = options.seed ?? 42;
  const rng = () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const result: { timestampMs: number; rrMs: number; rawRR1024: number }[] = [];
  const freqHz = options.breathingRateBpm / 60;
  let tMs = 0;
  let idx = 0;

  while (tMs < options.durationSeconds * 1000) {
    const tSec = tMs / 1000;
    const hr = baselineHr + (amplitude / 2) * Math.sin(2 * Math.PI * freqHz * tSec);
    let rrMs = 60000 / hr + (noise > 0 ? gaussianRandom(rng) * noise : 0);
    if (artifactSet.has(idx)) {
      rrMs = rrMs * 0.58;
    }
    const rawRR1024 = millisecondsToRr1024(rrMs);
    const quantized = rr1024ToMilliseconds(rawRR1024);
    tMs += quantized;
    result.push({ timestampMs: tMs, rrMs: quantized, rawRR1024 });
    idx += 1;
  }

  return result;
}