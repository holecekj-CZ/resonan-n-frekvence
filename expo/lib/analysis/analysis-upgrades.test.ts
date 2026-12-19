import { describe, expect, it } from "bun:test";
import { computeCyclePlan } from "@/lib/domain/pacer";
import { millisecondsToRr1024 } from "@/lib/device/bleParser";
import { computePhaseCoherence } from "@/lib/analysis/phase";
import { computeCycleOscillationMetrics } from "@/lib/analysis/hrv";
import { evaluateSessionResonance } from "@/lib/analysis/resonance";
import { processEpochArtifacts } from "@/lib/signal/artifacts";
import { expandCleanBeats } from "@/lib/signal/series";
import { computeWelchSpectralMetrics } from "@/lib/signal/spectral";
import {
  ANALYSIS_VERSION,
  DEFAULT_ANALYSIS_CONFIG,
  DEFAULT_ARTIFACT_THRESHOLDS,
  type RRIntervalRecord,
} from "@/lib/domain/types";
import { buildSyntheticSessionForTest, generateSyntheticRrSeries } from "./synthetic-rr.test";

function toRecords(rrValues: number[]): RRIntervalRecord[] {
  let t = 0;
  return rrValues.map((rr, i) => {
    t += rr;
    return {
      id: `r-${i}`,
      sessionId: "s",
      epochId: "e",
      phaseType: "analysis",
      sequenceNumber: i + 1,
      timestampMs: t,
      rawRR1024: millisecondsToRr1024(rr),
      rrMilliseconds: rr,
      cleanedRR: rr,
      packetBatchId: i,
      artifactFlag: false,
      artifactType: null,
      correctionType: "none",
      correctionReason: null,
      manualOverride: null,
    };
  });
}

function seriesToRecords(
  series: Array<{ timestampMs: number; rrMs: number; rawRR1024: number }>,
): RRIntervalRecord[] {
  return series.map((p, i) => ({
    id: `rr-${i}`,
    sessionId: "s",
    epochId: "e",
    phaseType: "analysis",
    sequenceNumber: i + 1,
    timestampMs: p.timestampMs,
    rawRR1024: p.rawRR1024,
    rrMilliseconds: p.rrMs,
    cleanedRR: p.rrMs,
    packetBatchId: i,
    artifactFlag: false,
    artifactType: null,
    correctionType: "none",
    correctionReason: null,
    manualOverride: null,
  }));
}

describe("Priority 1: pacer-to-heart-rate phase coherence", () => {
  const plan = computeCyclePlan(6, 50, 50, 0, 0); // 10 s cycle
  const beatsFor = (waveDelaySeconds: number, noiseLevelMs = 2, rsa = 14) =>
    generateSyntheticRrSeries({
      durationSeconds: 180,
      breathingRateBpm: 6,
      rsaPeakToTroughHrBpm: rsa,
      noiseLevelMs,
      seed: 21,
      waveDelaySeconds,
    }).map((p) => ({ timeSec: p.timestampMs / 1000, rrMs: p.rrMs }));

  it("reports high coherence and a lag that follows the heart-rate wave", () => {
    // HR = sin(2*pi*f*(t - delay)) peaks at T/4 + delay; the 50:50 pacer level peaks at T/2.
    // delay 2.5 s puts both peaks together; delay 4 s -> heart rate 1.5 s later.
    // The generator takes each beat's rate at the START of its interval, half a beat
    // (~0.46 s) before the midpoint the analysis assigns it to, hence the 0.46 s offset.
    const inPhase = computePhaseCoherence(beatsFor(2.5), { startMs: 0, plan, pauses: [] });
    const late = computePhaseCoherence(beatsFor(4), { startMs: 0, plan, pauses: [] });

    expect(inPhase.coherence).toBeGreaterThan(0.9);
    expect(inPhase.lagSeconds).toBeGreaterThan(0.2);
    expect(inPhase.lagSeconds).toBeLessThan(0.7);
    expect(late.lagSeconds - inPhase.lagSeconds).toBeCloseTo(1.5, 0);
    expect(late.lagSeconds).toBeGreaterThan(1.7);
    expect(late.phaseDegrees).toBeCloseTo((late.lagSeconds / 10) * 360, 5);
  });

  it("reports low coherence when heart rate does not follow the pacer", () => {
    const noise = computePhaseCoherence(beatsFor(0, 30, 0), { startMs: 0, plan, pauses: [] });
    expect(noise.coherence).toBeLessThan(0.35);
  });

  it("keeps the phase correct across a pause that stopped the pacer", () => {
    // Heart rate keeps its rhythm relative to a pacer that stood still for 3 s before the data.
    const shifted = beatsFor(2.5).map((b) => ({ timeSec: b.timeSec + 3, rrMs: b.rrMs }));
    const res = computePhaseCoherence(shifted, {
      startMs: 0,
      plan,
      pauses: [{ fromMs: 0, toMs: 3000 }],
    });
    expect(res.coherence).toBeGreaterThan(0.9);
    expect(res.lagSeconds).toBeGreaterThan(0.2);
    expect(res.lagSeconds).toBeLessThan(0.7);
  });

  it("feeds coherence into the composite score and stamps the analysis version", () => {
    const mk = (bpm: number, rsa: number, noise: number, seed: number) => ({
      breathingRateBpm: bpm,
      durationSeconds: 180,
      rrSeries: generateSyntheticRrSeries({
        durationSeconds: 180,
        breathingRateBpm: bpm,
        rsaPeakToTroughHrBpm: rsa,
        noiseLevelMs: noise,
        seed,
      }),
    });
    const session = buildSyntheticSessionForTest(
      [mk(6, 6, 20, 1), mk(5, 18, 3, 2), mk(4, 8, 12, 3)],
      DEFAULT_ANALYSIS_CONFIG,
    );
    const { evaluation } = evaluateSessionResonance(session);
    expect(evaluation.analysisVersion).toBe(ANALYSIS_VERSION);
    expect(evaluation.candidateFrequencyBpm).toBe(5);
    const best = evaluation.epochResults.find((e) => e.breathingRateBpm === 5)!;
    expect(best.phase?.coherence).toBeGreaterThan(0.9);
    expect(best.normalizedCriteria["phaseCoherence"]).toBeGreaterThan(0.9);
  });

  it("evaluates a recording whose saved settings predate the new criteria", () => {
    const series = generateSyntheticRrSeries({
      durationSeconds: 180,
      breathingRateBpm: 5,
      rsaPeakToTroughHrBpm: 16,
      noiseLevelMs: 3,
      seed: 5,
    });
    const oldConfig = {
      ...DEFAULT_ANALYSIS_CONFIG,
      thresholds: { minRrMs: 300, maxRrMs: 2000, maxSuddenChangePercent: 20, bleGapMultiplier: 1.85 },
      weights: {
        peakToTroughHr: 0.25,
        lfPower: 0.18,
        dominantLfPeak: 0.12,
        spectralProminence: 0.12,
        oscillationRegularity: 0.11,
        cycleStability: 0.08,
        signalQuality: 0.08,
        validCycleAdequacy: 0.06,
      },
    };
    const session = buildSyntheticSessionForTest(
      [{ breathingRateBpm: 5, durationSeconds: 180, rrSeries: series }],
      oldConfig,
    );
    const { evaluation } = evaluateSessionResonance(session);
    const score = evaluation.epochResults[0]!.compositeScore;
    expect(Number.isFinite(score)).toBe(true);
    expect(score).toBeGreaterThan(0);
    expect(score).toBeLessThanOrEqual(100);
  });
});

describe("Priority 2: peak-to-trough from real extrema", () => {
  it("gives the same amplitude wherever the heart-rate wave sits relative to the pacer", () => {
    const amplitudes = [0, 1.5, 3, 4.5, 6, 7.5, 9, 10.5].map((delay) => {
      const series = generateSyntheticRrSeries({
        durationSeconds: 150,
        breathingRateBpm: 5,
        rsaPeakToTroughHrBpm: 14,
        noiseLevelMs: 1,
        seed: 31,
        waveDelaySeconds: delay,
      });
      return computeCycleOscillationMetrics(seriesToRecords(series), 5).medianPeakToTroughHR;
    });
    for (const amp of amplitudes) {
      expect(amp).toBeGreaterThan(13.2);
      expect(amp).toBeLessThan(14.6);
    }
    expect(Math.max(...amplitudes) - Math.min(...amplitudes)).toBeLessThan(0.6);
  });

  it("does not count cycles when heart rate oscillates at a different rhythm than the pacer", () => {
    const series = generateSyntheticRrSeries({
      durationSeconds: 150,
      breathingRateBpm: 9, // wave every 6.7 s
      rsaPeakToTroughHrBpm: 14,
      noiseLevelMs: 1,
      seed: 32,
    });
    const osc = computeCycleOscillationMetrics(seriesToRecords(series), 5); // pacer 12 s
    expect(osc.validCycleCount).toBe(0);
  });
});

describe("Priority 3: full-length spectral estimate", () => {
  const spectrumAt = (bpm: number) => {
    const s = generateSyntheticRrSeries({
      durationSeconds: 120,
      breathingRateBpm: bpm,
      rsaPeakToTroughHrBpm: 14,
      noiseLevelMs: 3,
      seed: 41,
    });
    return computeWelchSpectralMetrics(
      s.map((p) => ({ timeSec: p.timestampMs / 1000, rrMs: p.rrMs })),
      4,
    );
  };

  it("resolves 0.012 Hz on a 120 s epoch and separates 5.25 from 5.50 breaths/min", () => {
    const a = spectrumAt(5.25);
    const b = spectrumAt(5.5);
    expect(a.frequencyResolutionHz).toBeLessThanOrEqual(0.0125);
    expect(a.segmentCount).toBe(1);
    expect(a.dominantLfFrequencyBpm).toBeCloseTo(5.25, 1);
    expect(b.dominantLfFrequencyBpm).toBeCloseTo(5.5, 1);
    // The stored curve keeps its previous size
    expect(a.psd.length).toBeLessThanOrEqual(130);
  });
});

describe("Priority 4: missed beat rebuilt as real beats", () => {
  it("splits a doubled interval into two beats and keeps the measured duration", () => {
    const raw = [900, 910, 905, 908, 1810, 902, 904, 900, 910, 905];
    const res = processEpochArtifacts(toRecords(raw), "e", 10, 0, DEFAULT_ARTIFACT_THRESHOLDS);
    const rec = res.processed[4]!;
    expect(rec.artifactType).toBe("missed_beat");
    expect(rec.correctionType).toBe("split");
    expect(rec.splitCount).toBe(2);
    expect(rec.cleanedRR).toBeCloseTo(905, 5);
    expect(rec.rrMilliseconds).toBe(1810); // raw stays untouched

    const beats = expandCleanBeats(res.processed);
    expect(beats).toHaveLength(raw.length + 1);
    expect(beats.reduce((s, b) => s + b.rrMs, 0)).toBeCloseTo(
      raw.reduce((s, v) => s + v, 0),
      5,
    );
    expect(res.quality.usableDurationSeconds).toBeCloseTo(raw.reduce((s, v) => s + v, 0) / 1000, 5);
    // The inserted beat sits halfway inside the long interval
    expect(beats[5]!.timeSec - beats[4]!.timeSec).toBeCloseTo(0.905, 5);
  });

  it("splits a triple interval into three beats, also above the upper RR bound", () => {
    const raw = [800, 805, 798, 802, 2406, 800, 803, 799, 801, 800];
    const res = processEpochArtifacts(toRecords(raw), "e", 10, 0, DEFAULT_ARTIFACT_THRESHOLDS);
    const rec = res.processed[4]!;
    expect(rec.artifactType).toBe("missed_beat");
    expect(rec.splitCount).toBe(3);
    expect(rec.cleanedRR).toBeCloseTo(802, 5);
  });
});

describe("Priority 5: adaptive sudden-change threshold", () => {
  // A sharp but regular wave: peak 1100 ms is 25 % above the median of its neighbours.
  const wave = Array.from({ length: 40 }, (_, i) => [820, 940, 1100, 940][i % 4]!);

  it("keeps the peaks of a strong regular wave that the fixed 20 % limit rejects", () => {
    const fixed = processEpochArtifacts(toRecords(wave), "e", 38, 0, {
      ...DEFAULT_ARTIFACT_THRESHOLDS,
      adaptiveJumpMaxPercent: 20,
    });
    const adaptive = processEpochArtifacts(toRecords(wave), "e", 38, 0, DEFAULT_ARTIFACT_THRESHOLDS);
    expect(fixed.quality.suspectCount).toBeGreaterThan(5);
    expect(adaptive.quality.suspectCount).toBe(0);
  });

  it("still rejects a 23 % spike in a calm signal", () => {
    const calm = Array.from({ length: 30 }, (_, i) => 900 + (i % 3) * 4);
    calm[15] = 1110;
    const res = processEpochArtifacts(toRecords(calm), "e", 27, 0, DEFAULT_ARTIFACT_THRESHOLDS);
    expect(res.processed[15]!.artifactFlag).toBe(true);
    expect(res.quality.suspectCount).toBe(1);
  });

  it("still rejects a premature beat inside a strong wave", () => {
    // Smooth wave 700..1100 ms, 8 beats per cycle
    const smooth = Array.from({ length: 48 }, (_, i) => 900 + 200 * Math.sin((2 * Math.PI * i) / 8));
    const base = processEpochArtifacts(toRecords(smooth), "e", 43, 0, DEFAULT_ARTIFACT_THRESHOLDS);
    expect(base.quality.suspectCount).toBe(0);

    const withEctopic = [...smooth];
    withEctopic[24] = smooth[24]! * 0.72; // premature
    withEctopic[25] = smooth[25]! * 1.28; // compensatory pause
    const res = processEpochArtifacts(toRecords(withEctopic), "e", 43, 0, DEFAULT_ARTIFACT_THRESHOLDS);
    expect(res.processed[24]!.artifactFlag).toBe(true);
    expect(res.processed[25]!.artifactFlag).toBe(true);
  });
});
