import { describe, expect, it } from "vitest";
import { computeCyclePlan, evaluatePacerAtMs } from "@/lib/domain/pacer";
import {
  millisecondsToRr1024,
  parseHeartRateMeasurement,
  reconstructPacketTimestamps,
  rr1024ToMilliseconds,
} from "@/lib/device/bleParser";
import { generateSyntheticRrSeries } from "@/lib/device/simulator";
import { processEpochArtifacts } from "@/lib/signal/artifacts";
import { computeWelchSpectralMetrics } from "@/lib/signal/spectral";
import { computeCycleOscillationMetrics, computeTimeDomainMetrics } from "@/lib/analysis/hrv";
import {
  buildSyntheticSessionForTest,
  evaluateSessionResonance,
} from "@/lib/analysis/resonance";
import {
  DEFAULT_ANALYSIS_CONFIG,
  DEFAULT_ARTIFACT_THRESHOLDS,
  type RRIntervalRecord,
} from "@/lib/domain/types";

describe("Pacer calculations & monotonic timing", () => {
  it("computes exact 15 s cycle at 4 BPM with 40:60 inhale/exhale ratio", () => {
    const plan = computeCyclePlan(4, 40, 60, 0, 0);
    expect(plan.cycleDurationSeconds).toBeCloseTo(15, 5);
    expect(plan.inhaleDurationSeconds).toBeCloseTo(6, 5);
    expect(plan.exhaleDurationSeconds).toBeCloseTo(9, 5);
    expect(plan.segments.reduce((s, seg) => s + seg.durationSeconds, 0)).toBeCloseTo(15, 5);
  });

  it("handles optional holds and phase transitions accurately across cycles", () => {
    const plan = computeCyclePlan(5, 40, 60, 1, 1); // 12 s total, 10 s active -> 4 s in, 1 s hold, 6 s out, 1 s hold
    expect(plan.inhaleDurationSeconds).toBeCloseTo(4, 5);
    expect(plan.exhaleDurationSeconds).toBeCloseTo(6, 5);

    expect(evaluatePacerAtMs(2000, plan).phase).toBe("inhale");
    expect(evaluatePacerAtMs(4500, plan).phase).toBe("hold_after_inhale");
    expect(evaluatePacerAtMs(7000, plan).phase).toBe("exhale");
    expect(evaluatePacerAtMs(11500, plan).phase).toBe("hold_after_exhale");
    // Second cycle
    const cycle2 = evaluatePacerAtMs(13000, plan);
    expect(cycle2.cycleIndex).toBe(1);
    expect(cycle2.phase).toBe("inhale");
  });
});

describe("BLE Polar H10 Heart Rate Measurement parser", () => {
  it("converts 1/1024 s RR units accurately and parses multiple RR intervals per packet", () => {
    expect(rr1024ToMilliseconds(1024)).toBeCloseTo(1000, 5);
    expect(rr1024ToMilliseconds(896)).toBeCloseTo(875, 5);

    // Flags: 8-bit HR (bit 0 = 0), RR present (bit 4 = 1 -> 0x10)
    const buf = new ArrayBuffer(6);
    const view = new DataView(buf);
    view.setUint8(0, 0x10);
    view.setUint8(1, 68); // 68 BPM
    view.setUint16(2, 900, true); // RR1
    view.setUint16(4, 920, true); // RR2

    const parsed = parseHeartRateMeasurement(view);
    expect(parsed.heartRateBpm).toBe(68);
    expect(parsed.rrIntervalsRaw1024).toEqual([900, 920]);
    expect(parsed.rrIntervalsMs[0]).toBeCloseTo((900 * 1000) / 1024, 3);
    expect(parsed.rrIntervalsMs[1]).toBeCloseTo((920 * 1000) / 1024, 3);
  });

  it("reconstructs sequential RR timestamps rather than stamping packet arrival time", () => {
    const first = reconstructPacketTimestamps([880, 920], 10000, null);
    expect(first.hadTimelineGap).toBe(false);
    expect(first.timestampsMs[1]! - first.timestampsMs[0]!).toBeCloseTo(920, 2);

    // Simulate a 4-second BLE dropout gap
    const afterGap = reconstructPacketTimestamps([900], 16000, first.timestampsMs[1]!);
    expect(afterGap.hadTimelineGap).toBe(true);
  });
});

describe("RR artifact detection & quality scoring", () => {
  it("flags out-of-bounds, sudden jumps, and missed beats while keeping raw RR immutable", () => {
    const rawValues = [900, 910, 905, 908, 240, 902, 1650, 904, 900, 910];
    let t = 0;
    const records: RRIntervalRecord[] = rawValues.map((rr, i) => {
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

    const res = processEpochArtifacts(records, "e", 9, 0, DEFAULT_ARTIFACT_THRESHOLDS);
    expect(res.processed[4]!.artifactFlag).toBe(true);
    expect(res.processed[4]!.artifactType).toBe("out_of_bounds");
    expect(res.processed[4]!.rrMilliseconds).toBe(240); // immutable raw preserved
    expect(res.processed[6]!.artifactFlag).toBe(true);
    expect(res.processed[6]!.artifactType).toBe("missed_beat");
    expect(res.quality.suspectCount).toBe(2);
  });
});

describe("HRV time-domain, Welch PSD spectral analysis & resonance evaluation", () => {
  it("computes exact Mean RR, Mean HR, SDNN, and RMSSD", () => {
    const nn = [800, 900, 1000, 900, 800];
    const td = computeTimeDomainMetrics(nn);
    expect(td.meanRR).toBeCloseTo(880, 3);
    expect(td.sdnn).toBeCloseTo(83.666, 2);
    expect(td.rmssd).toBeCloseTo(100, 3);
  });

  it("identifies dominant LF frequency accurately on synthetic 4.5 BPM (0.075 Hz) and 6.0 BPM (0.10 Hz) signals", () => {
    const s45 = generateSyntheticRrSeries({
      durationSeconds: 180,
      breathingRateBpm: 4.5,
      rsaPeakToTroughHrBpm: 16,
      noiseLevelMs: 2,
      seed: 11,
    });
    const psd45 = computeWelchSpectralMetrics(
      s45.map((p) => ({ timeSec: p.timestampMs / 1000, rrMs: p.rrMs })),
      4,
    );
    expect(psd45.dominantLfFrequencyHz).toBeCloseTo(0.075, 2);
    expect(psd45.lfPowerMs2).toBeGreaterThan(500);

    const s60 = generateSyntheticRrSeries({
      durationSeconds: 180,
      breathingRateBpm: 6.0,
      rsaPeakToTroughHrBpm: 16,
      noiseLevelMs: 2,
      seed: 12,
    });
    const psd60 = computeWelchSpectralMetrics(
      s60.map((p) => ({ timeSec: p.timestampMs / 1000, rrMs: p.rrMs })),
      4,
    );
    expect(psd60.dominantLfFrequencyHz).toBeCloseTo(0.1, 2);
  });

  it("selects true resonance frequency, distinguishes regular oscillation from noise, and warns on unequal epoch lengths", () => {
    const ep55 = generateSyntheticRrSeries({
      durationSeconds: 180,
      breathingRateBpm: 5.5,
      rsaPeakToTroughHrBpm: 7,
      noiseLevelMs: 18,
      seed: 1,
    });
    const ep45 = generateSyntheticRrSeries({
      durationSeconds: 180,
      breathingRateBpm: 4.5,
      rsaPeakToTroughHrBpm: 18,
      noiseLevelMs: 3,
      seed: 2,
    });
    const ep38 = generateSyntheticRrSeries({
      durationSeconds: 180,
      breathingRateBpm: 3.8,
      rsaPeakToTroughHrBpm: 9,
      noiseLevelMs: 10,
      seed: 3,
    });

    const session = buildSyntheticSessionForTest(
      [
        { breathingRateBpm: 5.5, durationSeconds: 180, rrSeries: ep55 },
        { breathingRateBpm: 4.5, durationSeconds: 180, rrSeries: ep45 },
        { breathingRateBpm: 3.8, durationSeconds: 180, rrSeries: ep38 },
      ],
      DEFAULT_ANALYSIS_CONFIG,
    );

    const { evaluation } = evaluateSessionResonance(session);
    expect(evaluation.candidateFrequencyBpm).toBeCloseTo(4.5, 2);
    expect(evaluation.edgeOfRangeWarning).toBeNull();
    expect(evaluation.unequalEpochLengthsDetected).toBe(false);

    // Check cycle oscillation amplitude accuracy on the 4.5 BPM epoch
    const bestEpoch = evaluation.epochResults.find((e) => e.breathingRateBpm === 4.5)!;
    expect(bestEpoch.oscillation.medianPeakToTroughHR).toBeGreaterThan(15);
    expect(bestEpoch.oscillation.regularityScore).toBeGreaterThan(75);

    // Unequal epoch lengths warning test
    const epLong = generateSyntheticRrSeries({
      durationSeconds: 320,
      breathingRateBpm: 4.5,
      rsaPeakToTroughHrBpm: 18,
      noiseLevelMs: 3,
      seed: 4,
    });
    const unequalSession = buildSyntheticSessionForTest(
      [
        { breathingRateBpm: 5.5, durationSeconds: 180, rrSeries: ep55 },
        { breathingRateBpm: 4.5, durationSeconds: 320, rrSeries: epLong },
      ],
      DEFAULT_ANALYSIS_CONFIG,
    );
    const unequalEval = evaluateSessionResonance(unequalSession).evaluation;
    expect(unequalEval.unequalEpochLengthsDetected).toBe(true);
    expect(unequalEval.edgeOfRangeWarning).toBe("lower");
  });

  it("computes cycle-by-cycle oscillation metrics on valid RR records", () => {
    const series = generateSyntheticRrSeries({
      durationSeconds: 120,
      breathingRateBpm: 5.0,
      rsaPeakToTroughHrBpm: 14,
      noiseLevelMs: 1,
      seed: 7,
    });
    const recs: RRIntervalRecord[] = series.map((p, i) => ({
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
    const osc = computeCycleOscillationMetrics(recs, 5.0);
    expect(osc.validCycleCount).toBeGreaterThanOrEqual(8);
    expect(osc.medianPeakToTroughHR).toBeCloseTo(13.5, 0);
  });
});