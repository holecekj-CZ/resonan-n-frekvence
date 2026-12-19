import { Line, vec } from "@shopify/react-native-skia";
import { StyleSheet, Text } from "react-native";
import Animated, { useAnimatedStyle, useDerivedValue, type SharedValue } from "react-native-reanimated";

import { crisp, finite, LABEL_MAX_SCALE, pixel, useLabelScale } from "./core";

/** The value range the plot shows this frame; springs together with the values during a morph. */
export type Span = { lo: number; hi: number };

/** Plot rows: `top` and `bottom` keep the outer gridlines' labels inside the plot. */
export type Rows = { height: number; top: number; bottom: number };

export function yAt(v: number, lo: number, hi: number, rows: Rows): number {
  "worklet";
  if (!finite(v)) return NaN;
  return rows.top + (1 - (v - lo) / (hi - lo || 1)) * (rows.height - rows.top - rows.bottom);
}

type GridLineProps = {
  v: number;
  span: SharedValue<Span>;
  rows: Rows;
  width: number;
  color: string;
  strokeWidth?: number;
};

/** A hairline at value `v`, snapped to a device-pixel row, riding the animated span. */
export function GridLine({ v, span, rows, width, color, strokeWidth = pixel }: GridLineProps) {
  const y = useDerivedValue(() => crisp(yAt(v, span.value.lo, span.value.hi, rows)));
  const p1 = useDerivedValue(() => vec(0, y.value));
  const p2 = useDerivedValue(() => vec(width, y.value));
  return <Line p1={p1} p2={p2} color={color} strokeWidth={strokeWidth} />;
}

type TickLabelProps = {
  v: number;
  text: string;
  span: SharedValue<Span>;
  rows: Rows;
  gutter: number;
  color: string;
  strong?: boolean;
  hidden?: boolean;
};

/** A trailing gutter label centered on its gridline; hidden from VoiceOver like every axis label. */
export function TickLabel({ v, text, span, rows, gutter, color, strong, hidden }: TickLabelProps) {
  const box = Math.ceil(16 * useLabelScale());
  const style = useAnimatedStyle(() => {
    const y = yAt(v, span.value.lo, span.value.hi, rows);
    const out = !finite(y) || y < -1 || y > rows.height + 1;
    return { transform: [{ translateY: finite(y) ? y : -100 }], opacity: hidden || out ? 0 : 1 };
  });
  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.box, { width: gutter, height: box, top: -box / 2 }, style]}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      <Text
        style={[styles.tick, strong && styles.strong, { color }]}
        maxFontSizeMultiplier={LABEL_MAX_SCALE}
        numberOfLines={1}
      >
        {text}
      </Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  box: { position: "absolute", right: 0, justifyContent: "center" },
  tick: { textAlign: "right", fontSize: 12, fontVariant: ["tabular-nums"] },
  strong: { fontWeight: "600" },
});
