import { millisecondsToRr1024, rr1024ToMilliseconds } from "@/lib/device/bleParser";
import type {
  AnalysisConfig,
  EpochRecord,
  RRIntervalRecord,
  SessionRecord,
} from "@/lib/domain/types";

/**
 * Deterministic-capable Gaussian random helper (Box-Muller).
 */
function gaussianRandom(rng: () => number = Math.random): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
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
  /** Shifts the heart-rate wave later in time by this many seconds. */
  waveDelaySeconds?: number;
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
    const hr = baselineHr + (amplitude / 2) * Math.sin(2 * Math.PI * freqHz * (tSec - (options.waveDelaySeconds ?? 0)));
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

/**
 * Convenience helper for pure unit testing with synthetic epoch data.
 */
export function buildSyntheticSessionForTest(
  epochs: Array<{
    breathingRateBpm: number;
    durationSeconds: number;
    rrSeries: Array<{ timestampMs: number; rrMs: number; rawRR1024: number }>;
  }>,
  config: AnalysisConfig,
): SessionRecord {
  const sessionId = "test-session";
  const epochRecords: EpochRecord[] = [];
  const rrIntervals: RRIntervalRecord[] = [];
  let seq = 1;
  let offsetMs = 0;

  epochs.forEach((ep, idx) => {
    const epochId = `ep-${idx + 1}`;
    const cycleSec = 60 / ep.breathingRateBpm;
    epochRecords.push({
      id: epochId,
      sessionId,
      sequenceNumber: idx + 1,
      breathingRateBpm: ep.breathingRateBpm,
      totalDurationSeconds: ep.durationSeconds,
      adaptationDurationSeconds: 0,
      analysisDurationSeconds: ep.durationSeconds,
      inhaleDurationSeconds: cycleSec * 0.4,
      exhaleDurationSeconds: cycleSec * 0.6,
      holdAfterInhaleSeconds: 0,
      holdAfterExhaleSeconds: 0,
      startTimestampMs: offsetMs,
      endTimestampMs: offsetMs + ep.durationSeconds * 1000,
      status: "completed",
      qualityScore: 100,
    });

    for (const pt of ep.rrSeries) {
      rrIntervals.push({
        id: `rr-${seq}`,
        sessionId,
        epochId,
        phaseType: "analysis",
        sequenceNumber: seq++,
        timestampMs: offsetMs + pt.timestampMs,
        rawRR1024: pt.rawRR1024,
        rrMilliseconds: pt.rrMs,
        cleanedRR: pt.rrMs,
        packetBatchId: seq,
        artifactFlag: false,
        artifactType: null,
        correctionType: "none",
        correctionReason: null,
        manualOverride: null,
      });
    }
    offsetMs += ep.durationSeconds * 1000 + 5000;
  });

  return {
    id: sessionId,
    dateTimeIso: new Date().toISOString(),
    durationSeconds: epochs.reduce((s, e) => s + e.durationSeconds, 0),
    status: "completed",
    protocolId: "test-proto",
    protocolSnapshot: {
      id: "test-proto",
      name: "Test Protocol",
      description: "",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      defaultInhaleRatio: 40,
      defaultExhaleRatio: 60,
      defaultRecoveryDuration: 60,
      orderMode: "manual",
      epochs: [],
    },
    deviceId: "test-device",
    deviceName: "Test Polar H10",
    deviceSource: "polar_h10",
    isSimulated: false,
    notes: "",
    softwareVersion: "test",
    epochs: epochRecords,
    rrIntervals,
    artifactEvents: [],
    connectionEvents: [],
    phaseEvents: [],
    analysisConfig: config,
    evaluation: null,
  };
}
