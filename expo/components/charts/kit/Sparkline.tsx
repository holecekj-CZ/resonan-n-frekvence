import { Canvas, Circle, Path, Rect } from "@shopify/react-native-skia";
import { useMemo } from "react";
import { View } from "react-native";

import { useAppColorScheme, useThemeColors } from "./config";
import { curve, finite } from "./core";
import { chartTones } from "./tones";

export type SparklineProps = {
  /** Oldest first; `null`, `undefined` and `NaN` break the line. */
  data: (number | null | undefined)[];
  /** The metric's one color, the same as its full chart. */
  color?: string;
  /** The person's usual range, drawn behind in a light tint of the metric. */
  band?: { lo: number; hi: number };
  domain?: [number, number];
  width?: number;
  height?: number;
  /**
   * Set only when the sparkline stands alone; inside a row, leave it unset and give the row the
   * full reading as its label.
   */
  accessibilityLabel?: string;
};

const STROKE = 2;
const DOT = 2.75;

/** A word-sized line with no axes: the shape, the last value as a dot, and optionally the usual band. */
export function Sparkline({ data, color, band, domain, width = 88, height = 32, accessibilityLabel }: SparklineProps) {
  const c = useThemeColors();
  const scheme = useAppColorScheme();
  const tones = useMemo(() => chartTones(color ?? c.primary, scheme, c.background, c.foreground), [color, c, scheme]);

  const { line, last, bandRect } = useMemo(() => {
    const values = data.map((v) => (finite(v) ? v : NaN));
    const pool = [...values.filter(finite), ...(band ? [band.lo, band.hi] : [])];
    let lo = domain?.[0] ?? (pool.length ? Math.min(...pool) : 0);
    let hi = domain?.[1] ?? (pool.length ? Math.max(...pool) : 1);
    // At least 10% of the value's size, so a 2% wobble reads as flat rather than as a zigzag.
    const minSpan = Math.max(Math.abs((lo + hi) / 2) * 0.1, 1e-6);
    if (!domain && hi - lo < minSpan) {
      const mid = (lo + hi) / 2;
      lo = mid - minSpan / 2;
      hi = mid + minSpan / 2;
    }
    const pad = DOT + 1;
    const y = (v: number) => pad + (1 - (v - lo) / (hi - lo)) * (height - pad * 2);
    const n = values.length;
    const xs = values.map((_, i) => (n > 1 ? pad + (i / (n - 1)) * (width - pad * 2) : width / 2));
    const ys = values.map((v) => (finite(v) ? y(v) : NaN));
    const k = ys.reduce((acc, v, i) => (finite(v) ? i : acc), -1);
    return {
      line: curve(xs, ys),
      last: k >= 0 ? { x: xs[k], y: ys[k] } : null,
      bandRect: band ? { y: y(band.hi), h: Math.max(y(band.lo) - y(band.hi), 1) } : null,
    };
  }, [data, band, domain, width, height]);

  return (
    <View
      style={{ width, height }}
      accessible={!!accessibilityLabel}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole={accessibilityLabel ? "image" : undefined}
      importantForAccessibility={accessibilityLabel ? "yes" : "no-hide-descendants"}
      accessibilityElementsHidden={!accessibilityLabel}
    >
      <Canvas style={{ width, height }} pointerEvents="none">
        {bandRect && <Rect x={0} y={bandRect.y} width={width} height={bandRect.h} color={tones.rest} />}
        <Path
          path={line}
          style="stroke"
          strokeWidth={STROKE}
          color={tones.series}
          strokeJoin="round"
          strokeCap="round"
        />
        {last && <Circle cx={last.x} cy={last.y} r={DOT} color={tones.series} />}
      </Canvas>
    </View>
  );
}
