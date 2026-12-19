import { buildPacerCurve, getPacerCurvePoint } from "@/lib/domain/pacer-curve";
import type { CyclePlan } from "@/lib/domain/pacer";
import type { BreathingPhase } from "@/lib/domain/types";

export type PacerType = "circle" | "curve";

export function PacerTypeControl({ value, onChange }: {
  value: PacerType;
  onChange: (value: PacerType) => void;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-xs font-medium text-muted-foreground">Typ dechového paceru</legend>
      <div className="flex flex-wrap gap-2">
        {([ ["circle", "Kruhový pacer"], ["curve", "Křivkový pacer"] ] as const).map(([type, label]) => (
          <button key={type} type="button" aria-pressed={value === type} onClick={() => onChange(type)}
            className={`rounded-md border px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring ${value === type ? "border-primary bg-primary/10 text-primary" : "border-border bg-background text-muted-foreground"}`}>
            {label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export function BreathingPacer({ type, plan, phase, progress, level, remaining }: {
  type: PacerType;
  plan: CyclePlan;
  phase: BreathingPhase;
  progress: number;
  level: number;
  remaining: number;
}) {
  // Whole seconds only: tenths change too fast and distract from breathing.
  const secondsLeft = Math.max(1, Math.ceil(remaining));
  const color = phase === "inhale" || phase === "hold_after_inhale" ? "var(--signal-inhale)" : "var(--signal-exhale)";
  if (type === "curve") {
    const curve = buildPacerCurve(plan);
    const point = getPacerCurvePoint(plan, phase, progress);
    return (
      <div className="w-full max-w-xl space-y-2" data-testid="curve-pacer">
        <div className="flex justify-between text-xs text-muted-foreground"><span>Maximum nádechu</span><span>Průběh jednoho dechu →</span></div>
        <svg viewBox={`0 0 ${curve.width} ${curve.height}`} className="w-full" role="img" aria-label="Dechová křivka s aktuální polohou">
          {[32, 168].map((y) => <line key={y} x1="16" x2={curve.width - 16} y1={y} y2={y} stroke="var(--border)" strokeDasharray="4 5" />)}
          {curve.segments.map((segment) => <line key={segment.phase} x1={segment.start.x} y1={segment.start.y} x2={segment.end.x} y2={segment.end.y}
            stroke={segment.phase === "inhale" ? "var(--signal-inhale)" : segment.phase === "exhale" ? "var(--signal-exhale)" : "var(--muted-foreground)"}
            strokeWidth="4" strokeLinecap="round" />)}
          {point && <g data-testid="pacer-dot"><circle cx={point.x} cy={point.y} r="14" fill={color} opacity="0.18" /><circle cx={point.x} cy={point.y} r="7" fill={color} stroke="var(--background)" strokeWidth="2" /></g>}
        </svg>
        <div className="text-xs text-muted-foreground">Maximum výdechu</div>
        <div className="text-center font-mono text-2xl font-semibold tabular-nums">{secondsLeft} s</div>
      </div>
    );
  }
  const diameter = 88 + Math.max(0, Math.min(1, level)) * 136;
  return (
    <div className="relative flex h-60 w-60 items-center justify-center" data-testid="circle-pacer">
      <div className="absolute h-56 w-56 rounded-full border-[3px]" style={{ borderColor: "var(--signal-inhale)", boxShadow: "0 0 0 5px color-mix(in oklab, var(--signal-inhale) 10%, transparent)" }} data-testid="inhale-guide" />
      <div className="absolute rounded-full transition-[width,height] duration-75 ease-linear" style={{ width: diameter, height: diameter, backgroundColor: `color-mix(in oklab, ${color} 20%, transparent)`, border: `2px solid ${color}` }} />
      <div className="pointer-events-none absolute h-[88px] w-[88px] rounded-full border-2 border-dashed" style={{ borderColor: "var(--signal-exhale)" }} data-testid="exhale-guide" />
      <span className="relative font-mono text-2xl font-semibold tabular-nums text-foreground">{secondsLeft} s</span>
    </div>
  );
}