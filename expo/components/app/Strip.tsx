import { useState } from "react";
import { View, type LayoutChangeEvent } from "react-native";
import Svg, { Line, Polyline, Rect } from "react-native-svg";

import { Text } from "@/components/ui/Text";
import { useSignalColors, useThemeColors } from "@/lib/theme";

const CELL = 12;

/**
 * The app's signature: a band of chart-recorder paper, edge to edge, with one ink trace on a fine grid.
 * `values` is any evenly stepped series (RR intervals, heart rate); gaps are `null`.
 */
export function Strip({
  values,
  height = 156,
  emptyText,
  shadeUntil,
  accessibilityLabel,
}: {
  values: (number | null)[];
  height?: number;
  emptyText?: string;
  /** Share of the width (0..1) shaded from the start: the adaptation part that is not evaluated. */
  shadeUntil?: number;
  accessibilityLabel: string;
}) {
  const [width, setWidth] = useState(0);
  const s = useSignalColors();
  const c = useThemeColors();
  const onLayout = (e: LayoutChangeEvent) => setWidth(Math.round(e.nativeEvent.layout.width));

  const present = values.filter((v): v is number => v !== null && Number.isFinite(v));
  const hasTrace = present.length >= 2 && width > 0;

  const segments: string[] = [];
  if (hasTrace) {
    const lo = Math.min(...present);
    const hi = Math.max(...present);
    const span = Math.max(1e-6, hi - lo);
    const pad = CELL * 1.5;
    const step = values.length > 1 ? width / (values.length - 1) : width;
    let current: string[] = [];
    values.forEach((v, i) => {
      if (v === null || !Number.isFinite(v)) {
        if (current.length > 1) segments.push(current.join(" "));
        current = [];
        return;
      }
      const y = height - pad - ((v - lo) / span) * (height - pad * 2);
      current.push(`${(i * step).toFixed(1)},${y.toFixed(1)}`);
    });
    if (current.length > 1) segments.push(current.join(" "));
  }

  const columns = width > 0 ? Math.ceil(width / CELL) : 0;
  const rows = Math.ceil(height / CELL);

  return (
    <View
      onLayout={onLayout}
      style={{ height, backgroundColor: s.paper }}
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
    >
      {width > 0 ? (
        <Svg width={width} height={height}>
          {Array.from({ length: columns + 1 }, (_, i) => (
            <Line
              key={`v${i}`}
              x1={i * CELL}
              x2={i * CELL}
              y1={0}
              y2={height}
              stroke={i % 5 === 0 ? s.gridStrong : s.grid}
              strokeWidth={i % 5 === 0 ? 1 : 0.5}
            />
          ))}
          {Array.from({ length: rows + 1 }, (_, i) => (
            <Line
              key={`h${i}`}
              x1={0}
              x2={width}
              y1={i * CELL}
              y2={i * CELL}
              stroke={i % 5 === 0 ? s.gridStrong : s.grid}
              strokeWidth={i % 5 === 0 ? 1 : 0.5}
            />
          ))}
          {shadeUntil && shadeUntil > 0 ? (
            <Rect x={0} y={0} width={width * Math.min(1, shadeUntil)} height={height} fill={c.mutedForeground} opacity={0.14} />
          ) : null}
          {segments.map((points, i) => (
            <Polyline
              key={i}
              points={points}
              fill="none"
              stroke={c.foreground}
              strokeWidth={1.75}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ))}
        </Svg>
      ) : null}
      {!hasTrace && emptyText ? (
        <View className="absolute inset-0 items-center justify-center px-margin">
          <Text className="text-center text-[15px] leading-[20px] text-muted-foreground">{emptyText}</Text>
        </View>
      ) : null}
    </View>
  );
}
