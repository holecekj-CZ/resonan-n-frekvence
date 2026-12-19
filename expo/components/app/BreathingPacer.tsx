import { View } from "react-native";
import Svg, { Circle, G, Line } from "react-native-svg";

import { Text } from "@/components/ui/Text";
import type { CyclePlan } from "@/lib/domain/pacer";
import { buildPacerCurve, getPacerCurvePoint } from "@/lib/domain/pacer-curve";
import type { BreathingPhase } from "@/lib/domain/types";
import type { PacerType } from "@/lib/storage/store";
import { useSignalColors, useThemeColors } from "@/lib/theme";

const MIN = 88;
const MAX = 224;

/**
 * Both variants are drawn from the measurement loop's phase and progress, so switching between them
 * never restarts the timing. The countdown shows whole seconds only: tenths distract from breathing.
 */
export function BreathingPacer({
  type,
  plan,
  phase,
  progress,
  level,
  remaining,
}: {
  type: PacerType;
  plan: CyclePlan;
  phase: BreathingPhase;
  progress: number;
  level: number;
  remaining: number;
}) {
  const s = useSignalColors();
  const c = useThemeColors();
  const secondsLeft = Math.max(1, Math.ceil(remaining));
  const color = phase === "inhale" || phase === "hold_after_inhale" ? s.inhale : s.exhale;
  const label = `Zbývá ${secondsLeft} s`;

  if (type === "curve") {
    const curve = buildPacerCurve(plan);
    const point = getPacerCurvePoint(plan, phase, progress);
    return (
      <View className="w-full" accessible accessibilityRole="image" accessibilityLabel={`Dechová křivka. ${label}`}>
        <View className="flex-row justify-between">
          <Text className="text-[13px] leading-[18px] text-muted-foreground">Maximum nádechu</Text>
          <Text className="text-[13px] leading-[18px] text-muted-foreground">Průběh jednoho dechu →</Text>
        </View>
        <View style={{ width: "100%", aspectRatio: curve.width / curve.height }}>
          <Svg width="100%" height="100%" viewBox={`0 0 ${curve.width} ${curve.height}`}>
            {[32, 168].map((y) => (
              <Line key={y} x1={16} x2={curve.width - 16} y1={y} y2={y} stroke={c.border} strokeWidth={1.5} strokeDasharray="4 5" />
            ))}
            {curve.segments.map((segment) => (
              <Line
                key={segment.phase}
                x1={segment.start.x}
                y1={segment.start.y}
                x2={segment.end.x}
                y2={segment.end.y}
                stroke={segment.phase === "inhale" ? s.inhale : segment.phase === "exhale" ? s.exhale : c.mutedForeground}
                strokeWidth={4}
                strokeLinecap="round"
              />
            ))}
            {point ? (
              <G>
                <Circle cx={point.x} cy={point.y} r={15} fill={color} opacity={0.2} />
                <Circle cx={point.x} cy={point.y} r={8} fill={color} stroke={c.background} strokeWidth={2} />
              </G>
            ) : null}
          </Svg>
        </View>
        <Text className="text-[13px] leading-[18px] text-muted-foreground">Maximum výdechu</Text>
        <Text className="text-center text-[28px] font-bold leading-[34px] text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
          {secondsLeft} s
        </Text>
      </View>
    );
  }

  const diameter = MIN + Math.max(0, Math.min(1, level)) * (MAX - MIN);
  return (
    <View
      style={{ width: MAX + 16, height: MAX + 16, alignItems: "center", justifyContent: "center" }}
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Dechový kruh. ${label}`}
    >
      {/* The inhale limit: a strong ring with a soft halo, so the outer edge is unmistakable. */}
      <View
        style={{ position: "absolute", width: MAX + 12, height: MAX + 12, borderRadius: (MAX + 12) / 2, borderWidth: 6, borderColor: s.inhale, opacity: 0.16 }}
      />
      <View style={{ position: "absolute", width: MAX, height: MAX, borderRadius: MAX / 2, borderWidth: 3, borderColor: s.inhale }} />
      <View
        style={{
          position: "absolute",
          width: diameter,
          height: diameter,
          borderRadius: diameter / 2,
          backgroundColor: color,
          opacity: 0.24,
        }}
      />
      <View
        style={{ position: "absolute", width: diameter, height: diameter, borderRadius: diameter / 2, borderWidth: 2, borderColor: color }}
      />
      {/* The exhale limit sits tight around the countdown, always visible. */}
      <View
        style={{ position: "absolute", width: MIN, height: MIN, borderRadius: MIN / 2, borderWidth: 2, borderStyle: "dashed", borderColor: s.exhale }}
      />
      <Text className="text-[28px] font-bold leading-[34px] text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
        {secondsLeft} s
      </Text>
    </View>
  );
}
