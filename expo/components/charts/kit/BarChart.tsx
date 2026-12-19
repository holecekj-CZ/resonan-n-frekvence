import {
  Canvas,
  Circle,
  DashPathEffect,
  Group,
  Line,
  LinearGradient,
  Path,
  Skia,
  vec,
  type SkPathBuilder,
} from "@shopify/react-native-skia";
import { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, Text, View, type LayoutChangeEvent } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import { useDerivedValue, useSharedValue, withSpring, type SharedValue } from "react-native-reanimated";

import { GridLine, TickLabel, yAt, type Rows, type Span } from "./Axis";
import { useAppColorScheme, useReduceMotion, useThemeColors } from "./config";
import {
  crisp,
  finite,
  fitDomain,
  formatTickValue,
  gutterFor,
  LABEL_MAX_SCALE,
  lerp,
  mix,
  nearestWithValue,
  tickDecimals,
  useChartA11y,
  useLabelScale,
  useScrub,
} from "./core";
import { Reading } from "./Reading";
import { categorical, chartTones, mixColor, type ChartTones } from "./tones";

export type BarPoint = {
  /** The slot's full name, shown and spoken when selected: "Saturday, Nov 7". */
  x: string;
  /** A sum. `null` or missing is an empty slot; 0 is a 2 pt stub. */
  y?: number | null;
  /** The x label under the slot ("Sat"). */
  tick?: string;
  /** Range mode: the low and high of the slot. */
  lo?: number | null;
  hi?: number | null;
  /** Stacked mode: one value per `stacked.names` entry. */
  parts?: (number | null | undefined)[];
};

/**
 * How a bar is drawn: `series` S, `emphasis` E (what the sentence names), `muted` the lightest tint of S
 * that still reads as data, `ink` the text color, `context` gray.
 */
export type BarRole = "series" | "emphasis" | "muted" | "ink" | "context";

export type BarChartProps = {
  data: BarPoint[];
  /** The metric's one color; every role is computed from it. */
  color?: string;
  unit: string;
  unitSpoken?: string;
  /** The statistic at rest: "Daily average". */
  label?: string;
  /** The statistic while a bar is selected: "Total". Defaults to `label`. */
  selectedLabel?: string;
  /** Reading at rest. */
  value?: number;
  /** Reading at rest as text, when it isn't one number ("2–5"). */
  valueText?: string;
  /** Under the value at rest: "Nov 3–9". A selected bar shows its `x` here. */
  period?: string;
  /** The sentence under the plot; also VoiceOver's value at rest. */
  summary: string;
  format?: (v: number) => string;
  formatTick?: (v: number) => string;
  describe?: (point: BarPoint, index: number) => string;
  /** A dashed rule with its label in the gutter. `color` overrides the secondary-text default. */
  goal?: { value: number; label?: string; color?: string };
  roles?: BarRole[] | ((point: BarPoint, index: number) => BarRole);
  /** A color per bar; wins over `roles`. */
  tone?: (point: BarPoint, index: number) => string;
  /** The last bar is today so far: drawn hollow. */
  partial?: boolean;
  /** A small dot above each bar this returns true for (goal met). */
  marks?: (point: BarPoint, index: number) => boolean;
  /** Stacked segments, bottom first; up to 5 hues, and a name "Other" draws gray. */
  stacked?: { names: string[]; colors?: string[] };
  /** Floating lo–hi capsules; a `gradient` colors them by value over one shared scale. */
  range?: { gradient?: { at: number; color: string }[] };
  /** A now dot on one range capsule. */
  now?: { index: number; value: number };
  domain?: [number, number];
  /** Fade the other bars while one is selected. */
  dimOnSelect?: boolean;
  demoSelect?: number;
  onSelect?: (index: number) => void;
  /** Bar width over slot width. */
  ratio?: number;
  /** Top corner radius. */
  radius?: number;
  /** Plot height in points. */
  height?: number;
  accessibilityLabel: string;
};

const TOP = 8;
const GAP = 16;
const MORPH = { dampingRatio: 1, duration: 450 } as const;
const BAR = 0;
const STUB = 1;
const CAPSULE = 2;
const SEGMENT = 3;
const HOLLOW = 4;

type Meta = { slot: number[]; kind: number[]; gapBelow: boolean[]; gapAbove: boolean[] };
type Geo = {
  fromA: number[];
  toA: number[];
  fromB: number[];
  toB: number[];
  fromLo: number;
  toLo: number;
  fromHi: number;
  toHi: number;
};
/** Every rectangle's two ends and the scale, at one moment of the morph. */
type Frame = { as: number[]; bs: number[]; lo: number; hi: number };
type Layout = { step: number; w: number; radius: number; rows: Rows };

function addBar(
  b: SkPathBuilder,
  x: number,
  w: number,
  ya: number,
  yb: number,
  kind: number,
  radius: number,
  below: boolean,
  above: boolean,
) {
  "worklet";
  if (!finite(ya) || !finite(yb) || !finite(x)) return;
  let top = Math.min(ya, yb);
  let bottom = Math.max(ya, yb);
  if (kind === STUB) top = bottom - 2;
  else if (kind === CAPSULE && bottom - top < w) {
    const mid = (top + bottom) / 2;
    top = mid - w / 2;
    bottom = mid + w / 2;
  } else if (bottom - top < 2) top = bottom - 2;
  if (above) top += 1;
  if (below) bottom -= 1;
  const h = bottom - top;
  if (h <= 0) return;
  const r = kind === CAPSULE ? w / 2 : kind === STUB ? Math.min(1, h / 2) : Math.min(radius, w / 2, h / 2);
  const rt = kind === SEGMENT && !above ? Math.min(radius, w / 2, h / 2) : kind === SEGMENT ? 0 : r;
  const rb = kind === CAPSULE || kind === STUB ? r : 0;
  b.addRRect({
    rect: { x, y: top, width: w, height: h },
    topLeft: { x: rt, y: rt },
    topRight: { x: rt, y: rt },
    bottomRight: { x: rb, y: rb },
    bottomLeft: { x: rb, y: rb },
  });
}

function barsPath(frame: Frame, meta: Meta, layout: Layout, members: number[], only: number) {
  "worklet";
  const { as, bs, lo, hi } = frame;
  const b = Skia.PathBuilder.Make();
  const { step, w, radius, rows } = layout;
  for (let i = 0; i < members.length; i++) {
    const k = members[i];
    if (only >= 0 && meta.slot[k] !== only) continue;
    const x = meta.slot[k] * step + (step - w) / 2;
    addBar(
      b,
      x,
      w,
      yAt(as[k], lo, hi, rows),
      yAt(bs[k], lo, hi, rows),
      meta.kind[k],
      radius,
      meta.gapBelow[k],
      meta.gapAbove[k],
    );
  }
  return b.detach();
}

/**
 * Bars for sums per day from zero, stacked shares, or floating ranges, with the reading above and the
 * sentence below.
 *
 * Selecting a bar (scrub, VoiceOver or `demoSelect`) turns the reading into a callout over that bar,
 * with a 1 pt rule down to it, as in Health.
 */
export function BarChart({
  data,
  color: colorProp,
  unit,
  unitSpoken = unit,
  label,
  selectedLabel,
  value,
  valueText,
  period,
  summary,
  format = (v) => `${Math.round(v)}`,
  formatTick,
  describe,
  goal,
  roles,
  tone,
  partial = false,
  marks,
  stacked,
  range,
  now,
  domain,
  dimOnSelect = true,
  demoSelect,
  onSelect,
  ratio,
  radius = 4,
  height = 220,
  accessibilityLabel,
}: BarChartProps) {
  const c = useThemeColors();
  const scheme = useAppColorScheme();
  const tones = useMemo(
    () => chartTones(colorProp ?? c.primary, scheme, c.background, c.foreground),
    [colorProp, c.primary, c.background, c.foreground, scheme],
  );
  const reduceMotion = useReduceMotion();
  const scale = useLabelScale();
  const [width, setWidth] = useState(0);
  const [readingH, setReadingH] = useState(0);
  const [boxW, setBoxW] = useState(0);
  const n = data.length;
  const mode = range ? "range" : stacked ? "stacked" : "sum";

  const partColors = useMemo(() => {
    if (!stacked) return [];
    const hues = stacked.colors ?? categorical(stacked.names.length);
    return stacked.names.map((name, i) => (name === "Other" ? tones.context : (hues[i] ?? tones.context)));
  }, [stacked, tones]);

  const totals = useMemo(
    () =>
      data.map((p) => {
        if (mode === "range") return finite(p.hi) ? p.hi : NaN;
        if (mode === "stacked") {
          const ps = (p.parts ?? []).filter(finite);
          return ps.length ? ps.reduce((s, v) => s + v, 0) : NaN;
        }
        return finite(p.y) ? p.y : NaN;
      }),
    [data, mode],
  );
  const lows = useMemo(() => data.map((p) => (mode === "range" && finite(p.lo) ? p.lo : NaN)), [data, mode]);
  const has = useMemo(() => totals.map((v) => finite(v)), [totals]);
  const lastIndex = has.lastIndexOf(true);

  const dom = useMemo(
    () => fitDomain([...totals, ...lows, goal?.value, now?.value], { zero: mode !== "range", domain }),
    [totals, lows, goal, now, mode, domain],
  );
  const decimals = tickDecimals(dom.ticks);
  const tickText = formatTick ?? ((v: number) => formatTickValue(v, decimals));
  const goalLabel = goal ? (goal.label ?? tickText(goal.value)) : "";
  const ticks = dom.ticks.map((v) => ({ v, text: tickText(v) }));
  const gutter = gutterFor([...ticks.map((t) => t.text), goalLabel], scale);
  const plotW = Math.max(width - gutter, 1);
  const step = plotW / Math.max(n, 1);
  const w = Math.max(2, step * (ratio ?? (mode === "range" ? 0.3 : 0.62)));
  // The zero line sits one point above the canvas edge so its snapped pixel row isn't clipped.
  const rows = useMemo<Rows>(() => ({ height, top: TOP, bottom: 1 }), [height]);
  const layout = useMemo<Layout>(() => ({ step, w, radius, rows }), [step, w, radius, rows]);

  const roleOf = (p: BarPoint, i: number): BarRole =>
    typeof roles === "function" ? roles(p, i) : (roles?.[i] ?? "series");
  const colorOf = (p: BarPoint, i: number) => tone?.(p, i) ?? roleColor(tones, roleOf(p, i));

  // Every drawn rectangle in data space, grouped by color so each color is one path.
  const { meta, as, bs, groups, members, hollow } = useMemo(() => {
    const m: Meta = { slot: [], kind: [], gapBelow: [], gapAbove: [] };
    const a: number[] = [];
    const b: number[] = [];
    const palette: string[] = [];
    const drawn: number[][] = [];
    const groupOf = (col: string) => {
      const g = palette.indexOf(col);
      if (g >= 0) return g;
      palette.push(col);
      drawn.push([]);
      return palette.length - 1;
    };
    const push = (slot: number, lo: number, hi: number, col: string, kind: number, below = false, above = false) => {
      if (kind !== HOLLOW) drawn[groupOf(col)].push(m.slot.length);
      m.slot.push(slot);
      m.kind.push(kind);
      m.gapBelow.push(below);
      m.gapAbove.push(above);
      a.push(lo);
      b.push(hi);
    };
    let hollowRect: { k: number; color: string } | null = null;
    data.forEach((p, i) => {
      if (mode === "range") {
        if (finite(p.lo) && finite(p.hi)) push(i, p.lo, p.hi, colorOf(p, i), CAPSULE);
      } else if (mode === "stacked") {
        const parts = (p.parts ?? []).map((v) => (finite(v) && v > 0 ? v : 0));
        const top = parts.reduce((last, v, j) => (v > 0 ? j : last), -1);
        let acc = 0;
        parts.forEach((v, j) => {
          if (v <= 0) return;
          push(i, acc, acc + v, partColors[j] ?? tones.context, SEGMENT, acc > 0, j !== top);
          acc += v;
        });
        if (top < 0 && finite(totals[i])) push(i, 0, 0, tones.series, STUB);
      } else if (finite(p.y)) {
        const col = colorOf(p, i);
        const kind = partial && i === lastIndex ? HOLLOW : p.y === 0 ? STUB : BAR;
        if (kind === HOLLOW) hollowRect = { k: a.length, color: col };
        push(i, 0, p.y, col, kind);
      }
    });
    return {
      meta: m,
      as: a,
      bs: b,
      groups: palette,
      members: drawn,
      hollow: hollowRect as { k: number; color: string } | null,
    };
  }, [data, mode, partColors, tones, partial, lastIndex, totals, roles, tone]);

  const signature = `${as.join(",")}|${bs.join(",")}|${dom.lo}|${dom.hi}`;
  const geo = useSharedValue<Geo>({
    fromA: as,
    toA: as,
    fromB: bs,
    toB: bs,
    fromLo: dom.lo,
    toLo: dom.lo,
    fromHi: dom.hi,
    toHi: dom.hi,
  });
  const progress = useSharedValue(1);
  const mounted = useRef(false);

  useEffect(() => {
    const g = geo.value;
    const t = progress.value;
    const same = g.toA.length === as.length;
    if (mounted.current && same && !reduceMotion) {
      geo.value = {
        fromA: mix(g.fromA, g.toA, t),
        toA: as,
        fromB: mix(g.fromB, g.toB, t),
        toB: bs,
        fromLo: lerp(g.fromLo, g.toLo, t),
        toLo: dom.lo,
        fromHi: lerp(g.fromHi, g.toHi, t),
        toHi: dom.hi,
      };
      progress.value = 0;
      progress.value = withSpring(1, MORPH);
    } else {
      geo.value = {
        fromA: as,
        toA: as,
        fromB: bs,
        toB: bs,
        fromLo: dom.lo,
        toLo: dom.lo,
        fromHi: dom.hi,
        toHi: dom.hi,
      };
      progress.value = 1;
    }
    mounted.current = true;
  }, [signature, reduceMotion]);

  const span = useDerivedValue<Span>(() => ({
    lo: lerp(geo.value.fromLo, geo.value.toLo, progress.value),
    hi: lerp(geo.value.fromHi, geo.value.toHi, progress.value),
  }));
  const frame = useDerivedValue<Frame>(() => {
    const g = geo.value;
    const t = progress.value;
    return {
      as: mix(g.fromA, g.toA, t),
      bs: mix(g.fromB, g.toB, t),
      lo: lerp(g.fromLo, g.toLo, t),
      hi: lerp(g.fromHi, g.toHi, t),
    };
  });

  const snap = useMemo(() => nearestWithValue(has), [has]);
  const scrub = useScrub({ count: n, slot: "bar", width: plotW, snap, demoSelect, onSelect });
  const { sel, active, index } = scrub;
  const restOpacity = useDerivedValue(() => (dimOnSelect ? 1 - active.value * 0.62 : 1));

  const goalY = useDerivedValue(() => (goal ? crisp(yAt(goal.value, span.value.lo, span.value.hi, rows)) : 0));
  const goalP1 = useDerivedValue(() => vec(0, goalY.value));
  const goalP2 = useDerivedValue(() => vec(plotW, goalY.value));

  const shown = index >= 0 && index < n ? data[index] : null;
  const pointText = (p: BarPoint, i: number) =>
    mode === "range"
      ? finite(p.lo) && finite(p.hi)
        ? `${format(p.lo)}–${format(p.hi)}`
        : "–"
      : finite(totals[i])
        ? format(totals[i])
        : "–";
  const readingText = shown
    ? pointText(shown, index)
    : (valueText ?? (finite(value) ? format(value) : lastIndex >= 0 ? pointText(data[lastIndex], lastIndex) : "–"));
  const readingLabel = shown ? (selectedLabel ?? label) : label;
  const detail = shown ? shown.x : period;
  const spoken = [readingLabel, `${readingText} ${unitSpoken}`, detail].filter(Boolean).join(", ");
  const speak = (i: number) => {
    const p = data[i];
    if (describe) return describe(p, i);
    if (!has[i]) return `${p.x}: no data`;
    if (mode === "stacked" && stacked) {
      const parts = (p.parts ?? [])
        .map((v, j) => (finite(v) && v > 0 ? `${stacked.names[j]} ${format(v)}` : null))
        .filter(Boolean);
      return `${p.x}: ${format(totals[i])} ${unitSpoken} in all; ${parts.join(", ")}`;
    }
    return `${p.x}: ${pointText(p, i)} ${unitSpoken}`;
  };
  const a11y = useChartA11y({
    count: n,
    label: accessibilityLabel,
    summary,
    describe: speak,
    hasValue: (i) => has[i],
    scrub,
    resetKey: signature,
  });

  const barTop = shown ? yAt(totals[index], dom.lo, dom.hi, rows) : NaN;
  const cx = index * step + step / 2;
  const boxLeft = Math.min(Math.max(cx - boxW / 2, 0), Math.max(width - boxW, 0));
  const xLabelW = Math.max(step, 28 * scale);

  return (
    <View>
      <Reading
        label={label}
        value={valueText ?? (finite(value) ? format(value) : readingText)}
        unit={unit}
        detail={period}
        spoken={
          shown
            ? spoken
            : [label, `${valueText ?? (finite(value) ? format(value) : readingText)} ${unitSpoken}`, period]
                .filter(Boolean)
                .join(", ")
        }
        ink={c.foreground}
        secondary={c.mutedForeground}
        style={[styles.reading, shown && styles.hidden]}
        hidden={!!shown}
        onLayout={(e) => setReadingH(e.nativeEvent.layout.height)}
      />
      {shown && (
        <>
          <View
            pointerEvents="none"
            style={[
              styles.rule,
              {
                left: crisp(cx) - 0.5,
                top: readingH,
                height: GAP + Math.max(barTop, 0),
                backgroundColor: tones.context,
              },
            ]}
          />
          <Reading
            label={readingLabel}
            value={readingText}
            unit={unit}
            detail={detail}
            spoken={spoken}
            ink={c.foreground}
            secondary={c.mutedForeground}
            style={[
              styles.reading,
              styles.callout,
              { left: boxLeft, backgroundColor: tones.callout, opacity: boxW ? 1 : 0 },
            ]}
            onLayout={(e) => setBoxW(e.nativeEvent.layout.width)}
          />
        </>
      )}
      <GestureDetector gesture={scrub.gesture}>
        <View
          onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
          style={{ height, marginTop: GAP }}
          {...a11y}
        >
          {width > 0 && (
            <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
              {ticks.map((t) => (
                <GridLine
                  key={t.v}
                  v={t.v}
                  span={span}
                  rows={rows}
                  width={plotW}
                  color={t.v === 0 && mode !== "range" ? tones.zero : tones.grid}
                />
              ))}
              <Group opacity={restOpacity}>
                {range?.gradient && range.gradient.length > 0 ? (
                  <GradientBars frame={frame} meta={meta} layout={layout} span={span} stops={range.gradient} />
                ) : (
                  groups.map((col, g) => (
                    <Bars
                      key={col}
                      frame={frame}
                      meta={meta}
                      layout={layout}
                      members={members[g]}
                      color={col}
                      only={-1}
                    />
                  ))
                )}
                {hollow && (
                  <Hollow
                    geo={geo}
                    progress={progress}
                    k={hollow.k}
                    meta={meta}
                    layout={layout}
                    color={hollow.color}
                    ground={tones.ground}
                  />
                )}
              </Group>
              {dimOnSelect && (
                <Group opacity={active}>
                  {groups.map((col, g) => (
                    <SelectedBars
                      key={col}
                      frame={frame}
                      meta={meta}
                      layout={layout}
                      members={members[g]}
                      color={col}
                      sel={sel}
                    />
                  ))}
                </Group>
              )}
              {marks && (
                <Marks
                  geo={geo}
                  progress={progress}
                  layout={layout}
                  data={data}
                  totals={totals}
                  marks={marks}
                  color={tones.series}
                />
              )}
              {goal && (
                <Line p1={goalP1} p2={goalP2} color={goal.color ?? tones.goal} strokeWidth={1}>
                  <DashPathEffect intervals={[3, 3]} />
                </Line>
              )}
              {now && finite(now.value) && now.index >= 0 && now.index < n && (
                <NowDot
                  span={span}
                  rows={rows}
                  x={now.index * step + step / 2}
                  value={now.value}
                  w={w}
                  ground={tones.ground}
                  ink={tones.ink}
                />
              )}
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
                hidden={!!goal && Math.abs(t.v - goal.value) < (dom.hi - dom.lo) * 0.08}
              />
            ))}
          {width > 0 && goal && (
            <TickLabel
              v={goal.value}
              text={goalLabel}
              span={span}
              rows={rows}
              gutter={gutter}
              color={goal.color ?? tones.goal}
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
                  color: i === index ? c.foreground : tones.label,
                  width: xLabelW,
                  left: i * step + step / 2 - xLabelW / 2,
                },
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

function roleColor(t: ChartTones, role: BarRole): string {
  switch (role) {
    case "emphasis":
      return t.emphasis;
    case "muted":
      return t.muted;
    case "ink":
      return t.ink;
    case "context":
      return t.context;
    default:
      return t.series;
  }
}

type BarsProps = {
  frame: SharedValue<Frame>;
  meta: Meta;
  layout: Layout;
  /** The rectangles of one color, as indexes into `meta`. */
  members: number[];
  color: string;
  only: number;
};

function Bars({ frame, meta, layout, members, color, only }: BarsProps) {
  const path = useDerivedValue(() => barsPath(frame.value, meta, layout, members, only), [meta, layout, members, only]);
  return <Path path={path} color={color} />;
}

function SelectedBars({
  frame,
  meta,
  layout,
  members,
  color,
  sel,
}: Omit<BarsProps, "only"> & { sel: SharedValue<number> }) {
  const path = useDerivedValue(
    () => barsPath(frame.value, meta, layout, members, sel.value < 0 ? -2 : sel.value),
    [meta, layout, members],
  );
  return <Path path={path} color={color} />;
}

type GradientBarsProps = {
  frame: SharedValue<Frame>;
  meta: Meta;
  layout: Layout;
  span: SharedValue<Span>;
  stops: { at: number; color: string }[];
};

// One shader over the whole scale, so a value has the same color on every capsule.
function GradientBars({ frame, meta, layout, span, stops }: GradientBarsProps) {
  const all = useMemo(() => meta.slot.map((_, k) => k), [meta]);
  const path = useDerivedValue(() => barsPath(frame.value, meta, layout, all, -1), [meta, layout, all]);
  const sorted = [...stops].sort((a, b) => a.at - b.at);
  const start = useDerivedValue(() =>
    vec(0, yAt(sorted[sorted.length - 1].at, span.value.lo, span.value.hi, layout.rows)),
  );
  const end = useDerivedValue(() => vec(0, yAt(sorted[0].at, span.value.lo, span.value.hi, layout.rows)));
  return (
    <Path path={path}>
      <LinearGradient start={start} end={end} colors={[...sorted].reverse().map((s) => s.color)} />
    </Path>
  );
}

type HollowProps = {
  geo: SharedValue<Geo>;
  progress: SharedValue<number>;
  k: number;
  meta: Meta;
  layout: Layout;
  color: string;
  ground: string;
};

function Hollow({ geo, progress, k, meta, layout, color, ground }: HollowProps) {
  const path = useDerivedValue(() => {
    const t = progress.value;
    const g = geo.value;
    const lo = lerp(g.fromLo, g.toLo, t);
    const hi = lerp(g.fromHi, g.toHi, t);
    const { step, w, radius, rows } = layout;
    const b = Skia.PathBuilder.Make();
    const x = meta.slot[k] * step + (step - w) / 2;
    addBar(
      b,
      x + 0.75,
      w - 1.5,
      yAt(lerp(g.fromA[k], g.toA[k], t), lo, hi, rows) - 0.75,
      yAt(lerp(g.fromB[k], g.toB[k], t), lo, hi, rows) + 0.75,
      BAR,
      radius,
      false,
      false,
    );
    return b.detach();
  }, [k, meta, layout]);
  return (
    <>
      <Path path={path} color={mixColor(ground, color, 0.18)} />
      <Path path={path} color={color} style="stroke" strokeWidth={1.5} />
    </>
  );
}

type MarksProps = {
  geo: SharedValue<Geo>;
  progress: SharedValue<number>;
  layout: Layout;
  data: BarPoint[];
  totals: number[];
  marks: (p: BarPoint, i: number) => boolean;
  color: string;
};

function Marks({ geo, progress, layout, data, totals, marks, color }: MarksProps) {
  const flagged = useMemo(() => data.map((p, i) => finite(totals[i]) && marks(p, i)), [data, totals, marks]);
  const path = useDerivedValue(() => {
    const t = progress.value;
    const lo = lerp(geo.value.fromLo, geo.value.toLo, t);
    const hi = lerp(geo.value.fromHi, geo.value.toHi, t);
    const b = Skia.PathBuilder.Make();
    for (let i = 0; i < flagged.length; i++) {
      if (!flagged[i]) continue;
      const y = yAt(totals[i], lo, hi, layout.rows);
      if (finite(y)) b.addCircle(i * layout.step + layout.step / 2, y - 10, 3);
    }
    return b.detach();
  }, [flagged, totals, layout]);
  return <Path path={path} color={color} />;
}

type NowDotProps = {
  span: SharedValue<Span>;
  rows: Rows;
  x: number;
  value: number;
  w: number;
  ground: string;
  ink: string;
};

function NowDot({ span, rows, x, value, w, ground, ink }: NowDotProps) {
  const cy = useDerivedValue(() => {
    const y = yAt(value, span.value.lo, span.value.hi, rows);
    return finite(y) ? y : -20;
  });
  const r = Math.max(3, w / 2 - 1.5);
  return (
    <>
      <Circle cx={x} cy={cy} r={r + 2} color={ground} />
      <Circle cx={x} cy={cy} r={r} color={ink} />
    </>
  );
}

const styles = StyleSheet.create({
  reading: { paddingVertical: 8, alignSelf: "flex-start" },
  hidden: { opacity: 0 },
  callout: { position: "absolute", top: 0, paddingHorizontal: 12, borderRadius: 10 },
  rule: { position: "absolute", width: 1 },
  xRow: { marginTop: 6 },
  xTick: { position: "absolute", textAlign: "center", fontSize: 12 },
  summary: { fontSize: 17, lineHeight: 22, marginTop: 16 },
});
