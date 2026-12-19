import { describe, expect, it } from "bun:test";
import { computeCyclePlan, evaluatePacerAtMs } from "@/lib/domain/pacer";
import { buildPacerCurve, getPacerCurvePoint } from "@/lib/domain/pacer-curve";

describe("Dechová křivka", () => {
  const plan = computeCyclePlan(5, 40, 60, 1, 1);

  it("keeps inhale and exhale ramps at 45 degrees with unequal durations", () => {
    const ramps = buildPacerCurve(plan).segments.filter((s) => s.phase === "inhale" || s.phase === "exhale");
    expect(ramps).toHaveLength(2);
    for (const ramp of ramps) {
      expect(ramp.end.x - ramp.start.x).toBeCloseTo(Math.abs(ramp.end.y - ramp.start.y), 10);
    }
    expect(ramps[0]!.end.y).toBeLessThan(ramps[0]!.start.y);
    expect(ramps[1]!.end.y).toBeGreaterThan(ramps[1]!.start.y);
  });

  it("moves along horizontal holds at the upper and lower levels", () => {
    const upper = getPacerCurvePoint(plan, "hold_after_inhale", 0.5)!;
    const lower = getPacerCurvePoint(plan, "hold_after_exhale", 0.5)!;
    expect(upper.y).toBe(32);
    expect(lower.y).toBe(168);
    expect(getPacerCurvePoint(plan, "hold_after_inhale", 1)!.x).toBeGreaterThan(upper.x);
    expect(getPacerCurvePoint(plan, "hold_after_exhale", 1)!.x).toBeGreaterThan(lower.x);
  });

  it("synchronizes the dot with phase timing and resets each cycle", () => {
    const tick = evaluatePacerAtMs(2000, plan);
    expect(getPacerCurvePoint(plan, tick.phase, tick.phaseProgress)).toEqual({ x: 96, y: 100 });
    const exhale = evaluatePacerAtMs(8000, plan);
    expect(exhale.phase).toBe("exhale");
    expect(getPacerCurvePoint(plan, exhale.phase, exhale.phaseProgress)!.y).toBe(100);
    const next = evaluatePacerAtMs(12000, plan);
    expect(getPacerCurvePoint(plan, next.phase, next.phaseProgress)).toEqual({ x: 28, y: 168 });
  });

  it("omits unset holds without gaps and has no dot during rest", () => {
    const noHolds = computeCyclePlan(5, 40, 60);
    const segments = buildPacerCurve(noHolds).segments;
    expect(segments).toHaveLength(2);
    expect(segments[0]!.end).toEqual(segments[1]!.start);
    expect(getPacerCurvePoint(noHolds, "rest", 0)).toBeNull();
  });
});