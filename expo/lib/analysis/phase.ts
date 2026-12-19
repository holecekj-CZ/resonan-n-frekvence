import type { PhaseCoherenceMetrics } from "@/lib/domain/types";
import { evaluatePacerAtMs, type CyclePlan } from "@/lib/domain/pacer";
import { detrendLinear, resampleUniformly, type TimedNNPoint } from "@/lib/signal/spectral";

export interface PacerTimeline {
  /** Session-clock time at which the pacer started its first inhale for this epoch. */
  startMs: number;
  plan: CyclePlan;
  /** Session-clock spans during which the pacer stood still. */
  pauses: Array<{ fromMs: number; toMs: number }>;
}

const LAG_STEP_SECONDS = 0.05;

/**
 * Cross-correlates the pacer's breathing level with heart rate.
 *
 * r(lag) = Pearson correlation of HR(t) with pacer(t - lag), searched over one breathing
 * cycle (-T/2..T/2). The peak value is the coherence; its lag is the phase delay.
 * The pacer is known exactly at any instant, so it is shifted analytically and no heart
 * rate samples are lost at the edges.
 *
 * The pacer stands in for respiration: without a breathing sensor the phase includes the
 * person's reaction delay to the pacer.
 */
export function computePhaseCoherence(
  beats: TimedNNPoint[],
  timeline: PacerTimeline,
  resamplingHz = 4,
): PhaseCoherenceMetrics {
  const limitations: string[] = [];
  const empty = (reason: string): PhaseCoherenceMetrics => ({
    coherence: 0,
    lagSeconds: 0,
    phaseDegrees: 0,
    analyzedSeconds: 0,
    limitations: [reason],
  });

  const cycleSec = timeline.plan.cycleDurationSeconds;
  // A beat is time-stamped at the END of its RR interval, but the heart rate it yields is
  // the average over that interval, so it belongs to the interval's midpoint. Without this
  // shift every phase would read about half a beat (~0.4-0.5 s) too late.
  const centered = beats.map((b) => ({ timeSec: b.timeSec - b.rrMs / 2000, rrMs: b.rrMs }));
  const { samples } = resampleUniformly(centered, resamplingHz);
  if (samples.length === 0 || cycleSec <= 0) {
    return empty("Příliš krátký záznam pro výpočet fázové koherence.");
  }

  let firstBeatSec = Infinity;
  for (const b of centered) firstBeatSec = Math.min(firstBeatSec, b.timeSec);

  const hrAll = detrendLinear(samples.map((rr) => (rr > 0 ? 60000 / rr : 0)));

  // Keep only samples taken while the pacer was running, with the pacer's own elapsed time.
  const hr: number[] = [];
  const cyclePosSec: number[] = [];
  let pausedSamples = 0;
  for (let i = 0; i < hrAll.length; i++) {
    const tMs = (firstBeatSec + i / resamplingHz) * 1000;
    let pausedBeforeMs = 0;
    let inPause = false;
    for (const p of timeline.pauses) {
      if (tMs >= p.fromMs && tMs < p.toMs) {
        inPause = true;
        break;
      }
      if (p.toMs <= tMs) pausedBeforeMs += p.toMs - p.fromMs;
    }
    const elapsedSec = (tMs - timeline.startMs - pausedBeforeMs) / 1000;
    if (inPause || elapsedSec < 0) {
      if (inPause) pausedSamples += 1;
      continue;
    }
    hr.push(hrAll[i] ?? 0);
    cyclePosSec.push(elapsedSec % cycleSec);
  }

  const analyzedSeconds = hr.length / resamplingHz;
  if (analyzedSeconds < 2 * cycleSec) {
    return empty("Záznam je kratší než dva dechové cykly — fázovou koherenci nelze určit.");
  }
  if (pausedSamples > 0) {
    limitations.push("Úseky s pozastaveným pacerem byly z výpočtu fáze vynechány.");
  }

  // One cycle of the pacer level on a fine grid; a lag is then a circular index shift.
  const steps = Math.max(8, Math.round(cycleSec / LAG_STEP_SECONDS));
  const stepSec = cycleSec / steps;
  const level: number[] = new Array(steps);
  for (let k = 0; k < steps; k++) {
    level[k] = evaluatePacerAtMs(k * stepSec * 1000, timeline.plan).circleLevel;
  }
  const posIdx = cyclePosSec.map((pos) => Math.round(pos / stepSec) % steps);

  const n = hr.length;
  const hrMean = hr.reduce((s, v) => s + v, 0) / n;
  let hrVar = 0;
  for (const v of hr) hrVar += (v - hrMean) * (v - hrMean);
  if (hrVar < 1e-9) {
    return { ...empty("Tepová frekvence v úseku nekolísá."), analyzedSeconds };
  }

  const correlationAtShift = (shift: number): number => {
    let sumP = 0;
    let sumPP = 0;
    let sumPH = 0;
    for (let i = 0; i < n; i++) {
      const p = level[(((posIdx[i] ?? 0) - shift) % steps + steps) % steps] ?? 0;
      sumP += p;
      sumPP += p * p;
      sumPH += p * ((hr[i] ?? 0) - hrMean);
    }
    const pVar = sumPP - (sumP * sumP) / n;
    return pVar > 1e-12 ? sumPH / Math.sqrt(pVar * hrVar) : 0;
  };

  const halfSteps = Math.floor(steps / 2);
  let bestShift = 0;
  let bestR = -Infinity;
  for (let shift = -halfSteps; shift < steps - halfSteps; shift++) {
    const r = correlationAtShift(shift);
    if (r > bestR) {
      bestR = r;
      bestShift = shift;
    }
  }

  // Parabolic refinement of the peak between neighbouring lags.
  const rPrev = correlationAtShift(bestShift - 1);
  const rNext = correlationAtShift(bestShift + 1);
  const curvature = rPrev - 2 * bestR + rNext;
  const offset = curvature < -1e-12 ? (0.5 * (rPrev - rNext)) / curvature : 0;
  let lagSeconds = (bestShift + Math.max(-0.5, Math.min(0.5, offset))) * stepSec;
  if (lagSeconds >= cycleSec / 2) lagSeconds -= cycleSec;
  if (lagSeconds < -cycleSec / 2) lagSeconds += cycleSec;

  limitations.push(
    "Fáze je vztažena k paceru, nikoli k měřenému dechu — zahrnuje reakční zpoždění dýchání za pacerem.",
  );

  return {
    coherence: Math.max(0, Math.min(1, bestR)),
    lagSeconds,
    phaseDegrees: (lagSeconds / cycleSec) * 360,
    analyzedSeconds,
    limitations,
  };
}
