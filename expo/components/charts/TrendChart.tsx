import {
  Canvas,
  Circle,
  DashPathEffect,
  Group,
  Line,
  LinearGradient,
  Path,
  rect,
  vec,
} from "@shopify/react-native-skia";
import { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, Text, View, type LayoutChangeEvent } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import { useDerivedValue, useSharedValue, withSpring } from "react-native-reanimated";

import { useReduceMotion } from "@/lib/motion";
import { useAppColorScheme, useThemeColors } from "@/lib/theme";

import {
  bandPath,
  chartTones,
  crisp,
  curve,
  finite,
  fitDomain,
  formatTickValue,
  GridLine,
  gutterFor,
  LABEL_MAX_SCALE,
  lerp,
  mix,
  nearestWithValue,
  Reading,
  resample,
  type Rows,
  type Span,
  tickDecimals,
  TickLabel,
  useChartA11y,
  useLabelScale,
  useScrub,
  withAlpha,
  yAt,
} from "./kit";

export type TrendPoint = { x: string; y: number | null | undefined; tick?: string };

/** A constant range, or one value per point (a rolling mean ± spread); `null` breaks it. */
export type TrendBand = { lo: number | (number | null)[]; hi: number | (number | null)[] };

export type TrendChartProps = {
  /** Oldest first, evenly spaced. `null`, `undefined` or `NaN` is a gap, never bridged. */
  data: TrendPoint[];
  /** The metric's one color, any hex or rgb(); every other tone is computed from it. */
  color?: string;
  unit: string;
  /** The unit as VoiceOver should say it ("beats per minute"); defaults to `unit`. */
  unitSpoken?: string;
  /** The statistic above the value: "Last night", "Average". */
  label?: string;
  /** Under the value at rest: the period ("Oct 11 – Nov 9"). A selected point shows its `x` here. */
  period?: string;
  /** The sentence under the plot that interprets it; also VoiceOver's value at rest. */
  summary: string;
  /** Reading at rest; defaults to the value at `now`, else the latest. */
  value?: number;
  format?: (y: number) => string;
  formatTick?: (y: number) => string;
  /** One point for VoiceOver, context first and spelled out: "Sunday, November 8: 7 hours 12 minutes". */
  describe?: (point: TrendPoint, index: number) => string;
  baseline?: { y: number; label: string };
  /** A gray context series; extra values past `data` are ignored. */
  compare?: (number | null | undefined)[];
  /** The person's usual range, drawn behind the line in a light tint of the metric. */
  band?: TrendBand;
  /** A fixed value range (0–100 %) instead of one fitted to the data. */
  domain?: [number, number];
  /** Index of the last measured point; the line after it is a forecast, dashed. */
  now?: number;
  /** The last point is still accumulating (today so far). */
  partial?: boolean;
  /** Fades an area under the line; off by default when a band is drawn. */
  area?: boolean;
  onSelect?: (index: number) => void;
  /** A fixed selected index, for screenshots. */
  demoSelect?: number;
  /** Plot height in points. */
  height?: number;
  accessibilityLabel: string;
};

const INSET = 8;
const MORPH = { dampingRatio: 1, duration: 450 } as const;

type Geometry = {
  fromV: number[];
  toV: number[];
  fromC: number[];
  toC: number[];
  fromL: number[];
  toL: number[];
  fromH: number[];
  toH: number[];
  fromLo: number;
  toLo: number;
  fromHi: number;
  toHi: number;
};

type Frame = { lo: number; hi: number; ys: number[]; cs: number[]; ls: number[]; hs: number[] };

function toYs(vs: number[], lo: number, hi: number, rows: Rows): number[] {
  "worklet";
  const out: number[] = new Array(vs.length);
  for (let i = 0; i < vs.length; i++) out[i] = yAt(vs[i], lo, hi, rows);
  return out;
}

const fill = (src: number | (number | null | undefined)[] | undefined, n: number): number[] | null =>
  src === undefined
    ? null
    : Array.from({ length: n }, (_, i) => {
        const v = typeof src === "number" ? src : src[i];
        return finite(v) ? v : NaN;
      });

/**
 * A line chart for a rate or level over time, with its reading above and its sentence below.
 *
 * Scrubbing swaps the reading to the point under the finger with a haptic per step; a data change
 * morphs values and the value range together; VoiceOver adjusts through the points.
 */
export function TrendChart({
  data,
  color: colorProp,
  unit,
  unitSpoken = unit,
  label,
  period,
  summary,
  value,
  format = (y) => `${Math.round(y)}`,
  formatTick,
  describe,
  baseline,
  compare,
  band,
  domain,
  now,
  partial = false,
  area,
  onSelect,
  demoSelect,
  height = 220,
  accessibilityLabel,
}: TrendChartProps) {
  const c = useThemeColors();
  const scheme = useAppColorScheme();
  const tones = useMemo(
    () => chartTones(colorProp ?? c.primary, scheme, c.background, c.foreground),
    [colorProp, c.primary, c.background, c.foreground, scheme],
  );
  const color = tones.series;
  const reduceMotion = useReduceMotion();
  const scale = useLabelScale();
  const [width, setWidth] = useState(0);
  const n = data.length;

  const values = useMemo(() => data.map((p) => (finite(p.y) ? p.y : NaN)), [data]);
  const cmp = useMemo(() => (compare ? fill(compare, n) : null), [compare, n]);
  const bandLo = useMemo(() => fill(band?.lo, n), [band, n]);
  const bandHi = useMemo(() => fill(band?.hi, n), [band, n]);
  const dom = useMemo(
    () => fitDomain([...values, ...(cmp ?? []), ...(bandLo ?? []), ...(bandHi ?? []), baseline?.y], { domain }),
    [values, cmp, bandLo, bandHi, baseline, domain],
  );
  const decimals = tickDecimals(dom.ticks);
  const tickText = formatTick ?? ((v: number) => formatTickValue(v, decimals));
  const ticks = dom.ticks.map((v) => ({ v, text: tickText(v) }));
  const gutter = gutterFor([...ticks.map((t) => t.text), baseline?.label ?? ""], scale);
  const plotW = Math.max(width - gutter, 1);
  const step = n > 1 ? plotW / (n - 1) : 0;
  const xs = useMemo(() => Array.from({ length: n }, (_, i) => (n === 1 ? plotW / 2 : i * step)), [n, step, plotW]);
  const lastIndex = values.reduce((acc, v, i) => (finite(v) ? i : acc), -1);
  const nowIndex = now !== undefined && finite(now) && now >= 0 && now < n ? Math.min(n - 1, Math.round(now)) : null;
  const dotIndex = nowIndex ?? lastIndex;
  const showArea = area ?? !band;
  const rows: Rows = { height, top: INSET, bottom: INSET };

  const signature = useMemo(
    () => [values, cmp, bandLo, bandHi].map((a) => a?.join(",") ?? "").join("|") + `|${dom.lo}|${dom.hi}`,
    [values, cmp, bandLo, bandHi, dom],
  );
  const target = (): Geometry => ({
    fromV: values,
    toV: values,
    fromC: cmp ?? [],
    toC: cmp ?? [],
    fromL: bandLo ?? [],
    toL: bandLo ?? [],
    fromH: bandHi ?? [],
    toH: bandHi ?? [],
    fromLo: dom.lo,
    toLo: dom.lo,
    fromHi: dom.hi,
    toHi: dom.hi,
  });
  const geo = useSharedValue<Geometry>(target());
  const progress = useSharedValue(1);
  const xsSV = useSharedValue<number[]>(xs);
  const mounted = useRef(false);

  // Keyed on the data's content, so a parent that re-creates equal arrays doesn't restart the morph.
  useEffect(() => {
    const t = progress.value;
    const g = geo.value;
    const next = target();
    if (mounted.current && !reduceMotion && g.toV.length > 0) {
      next.fromV = resample(mix(g.fromV, g.toV, t), n);
      if (cmp && g.toC.length) next.fromC = resample(mix(g.fromC, g.toC, t), n);
      if (bandLo && g.toL.length) next.fromL = resample(mix(g.fromL, g.toL, t), n);
      if (bandHi && g.toH.length) next.fromH = resample(mix(g.fromH, g.toH, t), n);
      next.fromLo = lerp(g.fromLo, g.toLo, t);
      next.fromHi = lerp(g.fromHi, g.toHi, t);
      geo.value = next;
      progress.value = 0;
      progress.value = withSpring(1, MORPH);
    } else {
      geo.value = next;
      progress.value = 1;
    }
    mounted.current = true;
  }, [signature, reduceMotion]);

  useEffect(() => {
    xsSV.value = xs;
  }, [xs, xsSV]);

  const frame = useDerivedValue<Frame>(() => {
    const t = progress.value;
    const g = geo.value;
    const lo = lerp(g.fromLo, g.toLo, t);
    const hi = lerp(g.fromHi, g.toHi, t);
    return {
      lo,
      hi,
      ys: toYs(mix(g.fromV, g.toV, t), lo, hi, rows),
      cs: toYs(mix(g.fromC, g.toC, t), lo, hi, rows),
      ls: toYs(mix(g.fromL, g.toL, t), lo, hi, rows),
      hs: toYs(mix(g.fromH, g.toH, t), lo, hi, rows),
    };
  });
  const span = useDerivedValue<Span>(() => ({ lo: frame.value.lo, hi: frame.value.hi }));
  const line = useDerivedValue(() => curve(xsSV.value, frame.value.ys));
  const areaPath = useDerivedValue(() => curve(xsSV.value, frame.value.ys, height - INSET));
  const comparison = useDerivedValue(() => curve(xsSV.value, frame.value.cs));
  const bandArea = useDerivedValue(() => bandPath(xsSV.value, frame.value.ls, frame.value.hs));
  const baseY = useDerivedValue(() => (baseline ? crisp(yAt(baseline.y, frame.value.lo, frame.value.hi, rows)) : 0));
  const baseP1 = useDerivedValue(() => vec(0, baseY.value));
  const baseP2 = useDerivedValue(() => vec(plotW, baseY.value));

  const snap = useMemo(() => nearestWithValue(values.map((v) => finite(v))), [values]);
  const scrub = useScrub({ count: n, slot: "point", width: plotW, snap, demoSelect, onSelect });
  const { sel, active, index } = scrub;

  const ruleX = useDerivedValue(() => (sel.value < 0 ? plotW : (xsSV.value[sel.value] ?? plotW)));
  const ruleY = useDerivedValue(() => {
    const y = sel.value < 0 ? NaN : frame.value.ys[sel.value];
    return finite(y) ? y : -20;
  });
  const p1 = useDerivedValue(() => vec(crisp(ruleX.value), 0));
  const p2 = useDerivedValue(() => vec(crisp(ruleX.value), height));
  const solidEnd = nowIndex !== null ? xs[nowIndex] : partial && lastIndex > 0 ? xs[lastIndex - 1] : plotW + 4;
  const scrubEdge = useDerivedValue(() => plotW + 4 - active.value * (plotW + 4 - ruleX.value));
  const solidClip = useDerivedValue(() => rect(-4, -4, Math.min(solidEnd, scrubEdge.value) + 4, height + 8));
  const dashClip = useDerivedValue(() => rect(solidEnd, -4, Math.max(scrubEdge.value - solidEnd, 0), height + 8));
  const dimClip = useDerivedValue(() => rect(scrubEdge.value, -4, plotW + 8, height + 8));
  const dotY = useDerivedValue(() => {
    const y = dotIndex >= 0 ? frame.value.ys[dotIndex] : NaN;
    return finite(y) ? y : -20;
  });
  const dotOpacity = useDerivedValue(() => 1 - active.value);

  const shown = index >= 0 && index < n ? data[index] : null;
  const restValue = value ?? (dotIndex >= 0 ? values[dotIndex] : NaN);
  const reading = shown && finite(shown.y) ? shown.y : restValue;
  const readingText = finite(reading) ? format(reading) : "–";
  const detail = shown ? shown.x : period;
  const spoken = [label, finite(reading) ? `${readingText} ${unitSpoken}` : "No data", detail]
    .filter(Boolean)
    .join(", ");
  const speak = (i: number) =>
    describe?.(data[i], i) ??
    `${data[i].x}: ${finite(data[i].y) ? `${format(data[i].y as number)} ${unitSpoken}` : "no data"}`;

  const a11y = useChartA11y({
    count: n,
    label: accessibilityLabel,
    summary,
    describe: speak,
    hasValue: (i) => finite(values[i]),
    scrub,
    resetKey: signature,
  });

  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);
  const xLabelW = 64 * scale;
  const hollow = partial && nowIndex === null;

  return (
    <View>
      <Reading
        label={label}
        value={readingText}
        unit={unit}
        detail={detail}
        spoken={spoken}
        ink={c.foreground}
        secondary={c.mutedForeground}
      />
      <GestureDetector gesture={scrub.gesture}>
        <View onLayout={onLayout} style={{ height, marginTop: 16 }} {...a11y}>
          {width > 0 && (
            <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
              {ticks.map((t) => (
                <GridLine key={t.v} v={t.v} span={span} rows={rows} width={plotW} color={tones.grid} />
              ))}
              {bandLo && bandHi && <Path path={bandArea} color={tones.rest} />}
              {cmp && (
                <Path
                  path={comparison}
                  style="stroke"
                  strokeWidth={2}
                  color={tones.context}
                  strokeJoin="round"
                  strokeCap="round"
                />
              )}
              {showArea && (
                <Group clip={solidClip}>
                  <Path path={areaPath}>
                    <LinearGradient
                      start={vec(0, 0)}
                      end={vec(0, height)}
                      colors={[withAlpha(color, scheme === "dark" ? 0.2 : 0.18), withAlpha(color, 0)]}
                    />
                  </Path>
                </Group>
              )}
              {baseline && (
                <Line p1={baseP1} p2={baseP2} color={tones.goal} strokeWidth={1}>
                  <DashPathEffect intervals={[3, 3]} />
                </Line>
              )}
              <Group clip={dimClip}>
                <Path
                  path={line}
                  style="stroke"
                  strokeWidth={2.5}
                  color={tones.dim}
                  strokeJoin="round"
                  strokeCap="round"
                />
              </Group>
              <Group clip={solidClip}>
                <Path path={line} style="stroke" strokeWidth={2.5} color={color} strokeJoin="round" strokeCap="round" />
              </Group>
              {(partial || nowIndex !== null) && (
                <Group clip={dashClip}>
                  <Path
                    path={line}
                    style="stroke"
                    strokeWidth={2.5}
                    color={color}
                    strokeCap="round"
                    opacity={nowIndex !== null ? 0.6 : 1}
                  >
                    <DashPathEffect intervals={[2, 5]} />
                  </Path>
                </Group>
              )}
              {dotIndex >= 0 && (
                <Group opacity={dotOpacity}>
                  <Circle cx={xs[dotIndex]} cy={dotY} r={6.5} color={c.background} />
                  <Circle cx={xs[dotIndex]} cy={dotY} r={4.5} color={hollow ? c.background : color} />
                  {hollow && (
                    <Circle cx={xs[dotIndex]} cy={dotY} r={3.75} color={color} style="stroke" strokeWidth={1.5} />
                  )}
                </Group>
              )}
              <Group opacity={active}>
                <Line p1={p1} p2={p2} color={tones.context} strokeWidth={1} />
                <Circle cx={ruleX} cy={ruleY} r={7} color={c.background} />
                <Circle cx={ruleX} cy={ruleY} r={5} color={color} />
              </Group>
            </Canvas>
          )}
          {width > 0 &&
            ticks.map((t) => (
              <TickLabel
                key={t.v}
                v={t.v}
                text={t.text}
                span={span}
                rows={rows}
                gutter={gutter}
                color={tones.label}
                hidden={!!baseline && Math.abs(t.v - baseline.y) < (dom.hi - dom.lo) * 0.08}
              />
            ))}
          {width > 0 && baseline && (
            <TickLabel
              v={baseline.y}
              text={baseline.label}
              span={span}
              rows={rows}
              gutter={gutter}
              color={tones.goal}
              strong
            />
          )}
        </View>
      </GestureDetector>
      <View
        style={[styles.xRow, { width: plotW, height: 18 * scale }]}
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
      >
        {data.map((p, i) =>
          p.tick ? (
            <Text
              key={i}
              maxFontSizeMultiplier={LABEL_MAX_SCALE}
              numberOfLines={1}
              style={[
                styles.xTick,
                {
                  color: tones.label,
                  width: xLabelW,
                  left: Math.min(Math.max(xs[i] - xLabelW / 2, 0), plotW - xLabelW),
                },
                xs[i] - xLabelW / 2 < 0 && { textAlign: "left" },
                xs[i] + xLabelW / 2 > plotW && { textAlign: "right" },
              ]}
            >
              {p.tick}
            </Text>
          ) : null,
        )}
      </View>
      {summary ? (
        <Text
          style={[styles.summary, { color: c.foreground }]}
          importantForAccessibility="no"
          accessibilityElementsHidden
        >
          {summary}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  xRow: { marginTop: 6 },
  xTick: { position: "absolute", textAlign: "center", fontSize: 12, fontVariant: ["tabular-nums"] },
  summary: { fontSize: 17, lineHeight: 22, marginTop: 16 },
});
