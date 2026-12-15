import type { BreathingPhase } from "./types";
import type { CyclePlan } from "./pacer";

/** Equal horizontal/vertical ramp lengths preserve 45° slopes at any tempo. */
export function buildPacerCurve(plan: CyclePlan) {
  const amplitude = 136;
  let x = 28;
  const segments = plan.segments.map((segment) => {
    const rising = segment.phase === "inhale";
    const falling = segment.phase === "exhale";
    const width = rising || falling
      ? amplitude
      : amplitude * segment.durationSeconds / Math.max(plan.inhaleDurationSeconds, plan.exhaleDurationSeconds);
    const start = { x, y: rising || segment.phase === "hold_after_exhale" ? 168 : 32 };
    x += width;
    const end = { x, y: falling || segment.phase === "hold_after_exhale" ? 168 : 32 };
    return { ...segment, start, end };
  });
  return { segments, width: x + 28, height: 200 };
}

export function getPacerCurvePoint(plan: CyclePlan, phase: BreathingPhase, progress: number) {
  const segment = buildPacerCurve(plan).segments.find((s) => s.phase === phase);
  if (!segment) return null;
  const fraction = Math.max(0, Math.min(1, progress));
  return {
    x: segment.start.x + (segment.end.x - segment.start.x) * fraction,
    y: segment.start.y + (segment.end.y - segment.start.y) * fraction,
  };
}