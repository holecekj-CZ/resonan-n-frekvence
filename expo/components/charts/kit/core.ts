import type { SkPath, SkPathBuilder } from "@shopify/react-native-skia";
import type { MutableRefObject } from "react";
import type { AccessibilityActionEvent } from "react-native";
import type { SharedValue } from "react-native-reanimated";

import { Skia } from "@shopify/react-native-skia";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, PixelRatio, useWindowDimensions } from "react-native";
import { Gesture } from "react-native-gesture-handler";
import { useAnimatedReaction, useSharedValue, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { useTick } from "./config";

const PR = PixelRatio.get();

/** One device pixel in points: the width of every chart hairline. */
export const pixel = 1 / PR;

/** Snaps a hairline's center onto a device-pixel row, so a 1 px line stays one sharp row. */
export function crisp(v: number): number {
  "worklet";
  return (Math.round(v * PR - 0.5) + 0.5) / PR;
}

/** True for a real number; `null`, `undefined` and `NaN` are gaps. */
export function finite(v: unknown): v is number {
  "worklet";
  return typeof v === "number" && Number.isFinite(v);
}

/**
 * Round tick values covering min–max in steps of 1, 2 or 5 × 10ⁿ, about three intervals.
 *
 * A flat or near-flat series is padded so it sits mid-plot instead of on the floor. `minStep` keeps
 * counts on whole numbers.
 */
export function niceTicks(min: number, max: number, minStep = 0): number[] {
  if (!finite(min) || !finite(max)) return [];
  if (min > max) [min, max] = [max, min];
  const mid = (min + max) / 2;
  if (max - min < Math.max(1e-9, Math.abs(mid) * 0.005)) {
    const pad = Math.abs(mid) * 0.1 || 1;
    min -= pad;
    max += pad;
  }
  const raw = (max - min) / 3;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max([1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw, minStep);
  const ticks: number[] = [];
  for (let t = Math.floor(min / step) * step; t <= max + step * 0.999 && ticks.length < 12; t += step) {
    ticks.push(+t.toFixed(6));
  }
  return ticks;
}

/** Decimals needed to tell ticks apart: 0 for steps ≥ 1, 1 for 0.5, 2 for 0.05. */
export function tickDecimals(ticks: number[]): number {
  if (ticks.length < 2) return 0;
  const step = Math.abs(ticks[1] - ticks[0]);
  return step >= 1 ? 0 : Math.min(4, Math.ceil(-Math.log10(step) - 1e-9));
}

/** A tick value at the ticks' own precision, with digit grouping: "12,000", "0.5". */
export function formatTickValue(v: number, decimals: number): string {
  const [int, frac] = Math.abs(v).toFixed(decimals).split(".");
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${v < 0 ? "−" : ""}${grouped}${frac ? `.${frac}` : ""}`;
}

export type Domain = { lo: number; hi: number; ticks: number[] };

/**
 * The value domain for a plot: nice ticks around the finite values, or a fixed `domain`.
 *
 * `zero` keeps 0 inside (bars for sums); rates leave it out so a line isn't flattened.
 */
export function fitDomain(
  values: unknown[],
  opts: { zero?: boolean; domain?: [number, number]; minStep?: number } = {},
): Domain {
  const { domain, zero, minStep = 0 } = opts;
  if (domain && finite(domain[0]) && finite(domain[1]) && domain[1] > domain[0]) {
    const [lo, hi] = domain;
    const ticks = niceTicks(lo, hi, minStep).filter((t) => t >= lo - 1e-9 && t <= hi + 1e-9);
    return { lo, hi, ticks };
  }
  const vs = values.filter(finite);
  let mn = vs.length > 0 ? Math.min(...vs) : 0;
  let mx = vs.length > 0 ? Math.max(...vs) : 1;
  if (zero) {
    mn = Math.min(0, mn);
    mx = Math.max(0, mx);
    if (mx === mn) mx = mn + Math.max(1, minStep);
  }
  const ticks = niceTicks(mn, mx, minStep);
  return { lo: ticks[0], hi: ticks[ticks.length - 1], ticks };
}

/** Linear resample to `n` slots; `NaN` gaps take their neighbor's value so a morph has somewhere to start. */
export function resample(ys: number[], n: number): number[] {
  if (ys.length === n) return ys;
  if (ys.length === 0) return Array.from({ length: n }, () => NaN);
  return Array.from({ length: n }, (_, i) => {
    const p = n === 1 ? 0 : (i / (n - 1)) * (ys.length - 1);
    const a = Math.floor(p);
    const b = Math.min(a + 1, ys.length - 1);
    const ya = ys[a];
    const yb = ys[b];
    if (!finite(ya)) return yb;
    if (!finite(yb)) return ya;
    return ya + (yb - ya) * (p - a);
  });
}

/** `from` → `to` at `t`; a gap in `to` stays a gap, a gap in `from` jumps straight to `to`. */
export function mix(from: number[], to: number[], t: number): number[] {
  "worklet";
  const out = Array.from<number>({ length: to.length });
  for (let i = 0; i < to.length; i++) {
    const y = to[i];
    const f = from[i];
    out[i] = !finite(y) ? NaN : !finite(f) ? y : f + (y - f) * t;
  }
  return out;
}

export function lerp(a: number, b: number, t: number): number {
  "worklet";
  return a + (b - a) * t;
}

/**
 * Appends a monotone cubic through each unbroken run of finite points, so the curve never
 * overshoots the data; with `floor` each run closes down to that y as an area.
 */
export function addCurve(b: SkPathBuilder, xs: number[], ys: number[], floor: number | null) {
  "worklet";
  const n = Math.min(xs.length, ys.length);
  const ok = (i: number) => finite(xs[i]) && finite(ys[i]);
  let start = 0;
  while (start < n) {
    while (start < n && !ok(start)) start++;
    if (start >= n) break;
    let end = start;
    while (end + 1 < n && ok(end + 1)) end++;
    const len = end - start + 1;
    const d: number[] = [];
    for (let i = start; i < end; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i] || 1));
    const m: number[] = [];
    for (let k = 0; k < len; k++) {
      if (len === 1) m.push(0);
      else if (k === 0) m.push(d[0]);
      else if (k === len - 1) m.push(d[len - 2]);
      else {
        const s0 = d[k - 1];
        const s1 = d[k];
        m.push(
          s0 * s1 <= 0
            ? 0
            : (Math.sign(s0) + Math.sign(s1)) * Math.min(Math.abs(s0), Math.abs(s1), Math.abs((s0 + s1) / 4)),
        );
      }
    }
    b.moveTo(xs[start], ys[start]);
    for (let k = 0; k < len - 1; k++) {
      const i = start + k;
      const h = (xs[i + 1] - xs[i]) / 3;
      b.cubicTo(xs[i] + h, ys[i] + m[k] * h, xs[i + 1] - h, ys[i + 1] - m[k + 1] * h, xs[i + 1], ys[i + 1]);
    }
    if (len === 1) b.lineTo(xs[start] + 0.5, ys[start]);
    if (floor !== null && finite(floor)) {
      b.lineTo(xs[end], floor);
      b.lineTo(xs[start], floor);
      b.close();
    }
    start = end + 1;
  }
}

export function curve(xs: number[], ys: number[], floor: number | null = null): SkPath {
  "worklet";
  const b = Skia.PathBuilder.Make();
  addCurve(b, xs, ys, floor);
  return b.detach();
}

/** Closed band between `lo` and `hi`, broken wherever either is missing. */
export function bandPath(xs: number[], lo: number[], hi: number[]): SkPath {
  "worklet";
  const b = Skia.PathBuilder.Make();
  const n = Math.min(xs.length, lo.length, hi.length);
  let start = -1;
  for (let i = 0; i <= n; i++) {
    const ok = i < n && finite(xs[i]) && finite(lo[i]) && finite(hi[i]);
    if (ok && start < 0) {
      start = i;
      b.moveTo(xs[i], hi[i]);
    } else if (ok) b.lineTo(xs[i], hi[i]);
    else if (start >= 0) {
      if (i - 1 === start) b.lineTo(xs[start] + 0.5, hi[start]);
      for (let j = i - 1; j >= start; j--) b.lineTo(xs[j], lo[j]);
      b.close();
      start = -1;
    }
  }
  return b.detach();
}

/** Each slot's nearest slot that has a value, or -1 when none does. */
export function nearestWithValue(has: boolean[]): number[] {
  const n = has.length;
  return has.map((_, i) => {
    for (let r = 0; r < n; r++) {
      if (has[i - r]) return i - r;
      if (has[i + r]) return i + r;
    }
    return -1;
  });
}

/** Dynamic Type scale for chart labels, capped so gutters and slots can't overflow. */
export const LABEL_MAX_SCALE = 1.4;
export function useLabelScale(): number {
  return Math.min(useWindowDimensions().fontScale || 1, LABEL_MAX_SCALE);
}

/** Trailing gutter wide enough for the longest label at 11 pt, scaled with Dynamic Type. */
export function gutterFor(labels: string[], scale: number, min = 28): number {
  const chars = labels.reduce((m, l) => Math.max(m, l.length), 0);
  return Math.ceil(Math.max(min, chars * 6.6 + 8) * scale);
}

export type Scrub = {
  gesture: ReturnType<typeof Gesture.Pan>;
  /** Selected index on the UI thread; -1 at rest. */
  sel: SharedValue<number>;
  /** 0 at rest, 1 while selected; eased so the rule fades in and out. */
  active: SharedValue<number>;
  /** The selected index on the JS thread, for the reading text. */
  index: number;
  /** Selects from JS (VoiceOver, a demo); `quiet` skips the haptic. -1 returns to rest. */
  select: (i: number, quiet?: boolean) => void;
  quiet: MutableRefObject<boolean>;
};

export type ScrubOptions = {
  count: number;
  /** "point": nearest point on a line (`Math.round`); "bar": the slot under the finger (`Math.floor`). */
  slot: "point" | "bar";
  /** Plot width in points. */
  width: number;
  /** Index → the index to select instead, e.g. from {@link nearestWithValue}; -1 selects nothing. */
  snap?: number[];
  /** A fixed selection for screenshots and docs. */
  demoSelect?: number;
  onSelect?: (index: number) => void;
};

/**
 * A horizontal pan across the plot that selects the point or bar under the finger.
 *
 * It activates after 4 pt sideways and fails after 12 pt vertical, so the page still scrolls.
 * A haptic ticks on every step up to 32 slots and every ⌈n/8⌉th beyond.
 */
export function useScrub({ count, slot, width, snap, demoSelect, onSelect }: ScrubOptions): Scrub {
  const demo = demoSelect !== undefined && demoSelect >= 0 && demoSelect < count ? demoSelect : -1;
  const sel = useSharedValue(demo);
  const active = useSharedValue(demo >= 0 ? 1 : 0);
  const [index, setIndex] = useState(demo);
  const quiet = useRef(false);
  const tick = useTick();
  const stride = count <= 32 ? 1 : Math.ceil(count / 8);
  const step = slot === "bar" ? width / Math.max(count, 1) : count > 1 ? width / (count - 1) : 0;
  const map = useMemo(() => snap ?? Array.from({ length: count }, (_, i) => i), [snap, count]);

  const onIndex = useCallback(
    (i: number) => {
      setIndex(i);
      if (i >= 0 && !quiet.current && i % stride === 0) tick();
      quiet.current = false;
      onSelect?.(i);
    },
    [stride, onSelect, tick],
  );

  useAnimatedReaction(
    () => sel.value,
    (i, prev) => {
      if (prev !== null && i !== prev) scheduleOnRN(onIndex, i);
    },
  );

  const select = useCallback(
    (i: number, silent = true) => {
      const k = i >= 0 && i < count ? i : -1;
      // An unchanged selection fires no reaction, so nothing would clear the flag.
      if (k !== sel.value) quiet.current = silent;
      setIndex(k);
      sel.value = k;
      active.value = k >= 0 ? 1 : withTiming(0, { duration: 180 });
    },
    [count, sel, active],
  );

  useEffect(() => {
    if (demo >= 0) select(demo);
  }, [demo, select]);

  const gesture = useMemo(() => {
    const pick = (x: number) => {
      "worklet";
      if (count <= 0 || step <= 0) return count === 1 ? (map[0] ?? -1) : -1;
      const raw = slot === "bar" ? Math.floor(x / step) : Math.round(x / step);
      return map[Math.min(Math.max(raw, 0), count - 1)] ?? -1;
    };
    return Gesture.Pan()
      .activeOffsetX([-4, 4])
      .failOffsetY([-12, 12])
      .onStart((e) => {
        active.value = withTiming(1, { duration: 120 });
        sel.value = pick(e.x);
      })
      .onUpdate((e) => {
        sel.value = pick(e.x);
      })
      .onFinalize(() => {
        active.value = withTiming(0, { duration: 180 });
        sel.value = -1;
      });
  }, [count, step, slot, map, sel, active]);

  return { gesture, sel, active, index, select, quiet };
}

export type ChartA11yOptions = {
  count: number;
  /** What the chart is and its range: "Reading, past 7 days". */
  label: string;
  /** Spoken at rest: the overview sentence. */
  summary: string;
  /** One point, context first and spelled out: "Saturday, November 7: 41 minutes". */
  describe: (index: number) => string;
  hasValue: (index: number) => boolean;
  /** Points per swipe; defaults to a week once there are more than 31. */
  stride?: number;
  scrub: Scrub;
  /** Changing it (new data) returns the chart to rest. */
  resetKey?: unknown;
};

const A11Y_IDLE_MS = 6000;

/**
 * Props that make a plot one VoiceOver/TalkBack adjustable element: swipe up and down to step
 * through the values, skipping gaps.
 *
 * React Native exposes no accessibility blur, so a step returns to rest after 6 s idle, on the
 * escape gesture, on new data, and when the screen reader turns off.
 */
export function useChartA11y({ count, label, summary, describe, hasValue, stride, scrub, resetKey }: ChartA11yOptions) {
  const by = stride ?? (count > 31 ? 7 : 1);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { select, index } = scrub;

  const rest = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    select(-1);
  }, [select]);

  useEffect(() => rest, [resetKey, rest]);
  useEffect(() => {
    const sub = AccessibilityInfo.addEventListener("screenReaderChanged", (on) => {
      if (!on) rest();
    });
    return () => sub.remove();
  }, [rest]);

  const step = (dir: 1 | -1) => {
    if (count === 0) return;
    let i = index < 0 ? (dir > 0 ? -1 : count) : index;
    i += dir * (index < 0 ? 1 : by);
    while (i >= 0 && i < count && !hasValue(i)) i += dir;
    if (i < 0 || i >= count) return;
    select(i);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(rest, A11Y_IDLE_MS);
  };

  const safe = index >= 0 && index < count;
  return {
    accessible: true,
    accessibilityRole: "adjustable" as const,
    accessibilityLabel: label,
    accessibilityValue: { text: safe ? describe(index) : summary },
    accessibilityActions: [{ name: "increment" as const }, { name: "decrement" as const }],
    onAccessibilityAction: (e: AccessibilityActionEvent) => step(e.nativeEvent.actionName === "increment" ? 1 : -1),
    onAccessibilityEscape: rest,
  };
}
