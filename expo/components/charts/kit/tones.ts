/**
 * Chart color roles computed from one metric color, so a builder passes a hex and gets every tone.
 *
 * Math: sRGB ↔ OKLab/OKLCH (Ottosson), WCAG 2 contrast. Mixing toward the ground is done in gamma-encoded
 * sRGB, the way React Native and Skia composite opacity, so a mixed hex matches the same color drawn at alpha.
 */

export type Scheme = "light" | "dark";
type RGB = [number, number, number];
export type Oklch = { l: number; c: number; h: number };

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Parses #rgb, #rgba, #rrggbb, #rrggbbaa, rgb() and rgba(); alpha is dropped. */
export function parseColor(input: string): RGB | null {
  const s = input.trim().toLowerCase();
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])([0-9a-f])?$/.exec(s);
  if (short)
    return [
      parseInt(short[1] + short[1], 16) / 255,
      parseInt(short[2] + short[2], 16) / 255,
      parseInt(short[3] + short[3], 16) / 255,
    ];
  const long = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})?$/.exec(s);
  if (long) return [parseInt(long[1], 16) / 255, parseInt(long[2], 16) / 255, parseInt(long[3], 16) / 255];
  const fn = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(s);
  if (fn) return [clamp01(+fn[1] / 255), clamp01(+fn[2] / 255), clamp01(+fn[3] / 255)];
  return null;
}

function toHex(rgb: RGB): string {
  return `#${rgb
    .map((u) =>
      Math.round(clamp01(u) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

/** Any accepted color as 6-digit hex; `fallback` when it can't be parsed. */
export function normalizeHex(input: string | undefined, fallback = "#000000"): string {
  const rgb = input ? parseColor(input) : null;
  return rgb ? toHex(rgb) : fallback;
}

const lin = (u: number) => (u <= 0.04045 ? u / 12.92 : ((u + 0.055) / 1.055) ** 2.4);
const gam = (u: number) => (u <= 0.0031308 ? 12.92 * u : 1.055 * Math.sign(u) * Math.abs(u) ** (1 / 2.4) - 0.055);

function rgbToOklab([r, g, b]: RGB): RGB {
  const [R, G, B] = [lin(r), lin(g), lin(b)];
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** Unclamped gamma sRGB; components outside 0–1 mean the color is out of gamut. */
function oklabToRgb([L, a, b]: RGB): RGB {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    gam(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    gam(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    gam(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

const inGamut = (rgb: RGB) => rgb.every((u) => u >= -1e-4 && u <= 1 + 1e-4);

export function toOklch(color: string): Oklch {
  const [L, a, b] = rgbToOklab(parseColor(color) ?? [0, 0, 0]);
  const c = Math.hypot(a, b);
  return { l: L, c, h: c < 1e-5 ? 0 : ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360 };
}

/** OKLCH to hex. Out of sRGB, chroma drops until it fits while lightness and hue hold. */
export function oklch(l: number, c: number, h: number): string {
  const L = clamp01(l);
  const at = (cc: number): RGB => {
    const r = (h * Math.PI) / 180;
    return oklabToRgb([L, cc * Math.cos(r), cc * Math.sin(r)]);
  };
  let rgb = at(Math.max(0, c));
  if (!inGamut(rgb)) {
    let lo = 0;
    let hi = Math.max(0, c);
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(at(mid))) lo = mid;
      else hi = mid;
    }
    rgb = at(lo);
  }
  return toHex(rgb);
}

/** `top` laid over `base` at opacity `t` (0–1), as a solid hex. */
export function mixColor(base: string, top: string, t: number): string {
  const a = parseColor(base) ?? [0, 0, 0];
  const b = parseColor(top) ?? [0, 0, 0];
  return toHex([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
}

/** CSS rgba() of a color at opacity `alpha`, for gradients and Skia paints. */
export function withAlpha(color: string, alpha: number): string {
  const [r, g, b] = parseColor(color) ?? [0, 0, 0];
  return `rgba(${Math.round(r * 255)}, ${Math.round(g * 255)}, ${Math.round(b * 255)}, ${clamp01(alpha)})`;
}

export function luminance(color: string): number {
  const [r, g, b] = (parseColor(color) ?? [0, 0, 0]).map(lin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2 contrast ratio, 1–21. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** Moves a color in OKLCH by `dl` lightness and `dc` chroma, gamut-clipped. */
export function shift(color: string, dl: number, dc = 0): string {
  const { l, c, h } = toOklch(color);
  return oklch(l + dl, Math.max(0, c + dc), h);
}

/**
 * The lightest tint of `color` toward `ground` that still has `min` contrast against it.
 *
 * Interpolates in OKLab, so the hue holds while lightness and chroma move toward the ground.
 */
export function tintAtContrast(color: string, ground: string, min: number): string {
  const a = rgbToOklab(parseColor(color) ?? [0, 0, 0]);
  const g = rgbToOklab(parseColor(ground) ?? [1, 1, 1]);
  const at = (t: number) =>
    toHex(oklabToRgb([a[0] + (g[0] - a[0]) * t, a[1] + (g[1] - a[1]) * t, a[2] + (g[2] - a[2]) * t]));
  if (contrast(color, ground) <= min) return normalizeHex(color);
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (contrast(at(mid), ground) >= min) lo = mid;
    else hi = mid;
  }
  return at(lo);
}

export type ChartTones = {
  /** S: the metric's marks, line and not-emphasized bars. */
  series: string;
  /** E: the marks the sentence names; pushed away from the ground. */
  emphasis: string;
  /** The lightest tint of S that still reads as data (2.8:1 on the ground): not-met days beside full S. */
  muted: string;
  /** The metric hue, light: "your normal" bands and other context fills. */
  rest: string;
  /** K: a comparison series, last period, "Other". Lighter than S. */
  context: string;
  /** Gridline hairline. */
  grid: string;
  /** The zero baseline under bars. */
  zero: string;
  /** Goal or plan rule (secondary text), drawn dashed at 1 pt. */
  goal: string;
  /** Axis and gutter labels. */
  label: string;
  /** S while another mark is selected; only during a touch or a shown selection. */
  dim: string;
  /** A ring or meter track in the metric hue. */
  track: string;
  /** Callout box behind a selected reading. */
  callout: string;
  ground: string;
  ink: string;
};

/**
 * Every chart color role from one metric hex, for one scheme and ground.
 *
 * `ink` defaults to black in light mode and white in dark. Neutrals are ink mixed into the ground, so
 * they follow a tinted ground instead of fighting it.
 */
export function chartTones(metric: string, scheme: Scheme, ground: string, ink?: string): ChartTones {
  const dark = scheme === "dark";
  const g = normalizeHex(ground, dark ? "#000000" : "#ffffff");
  const k = normalizeHex(ink, dark ? "#ffffff" : "#000000");
  const series = normalizeHex(metric, dark ? "#409cff" : "#0040dd");
  const neutral = (light: number, darkMix: number) => mixColor(g, k, dark ? darkMix : light);
  return {
    series,
    emphasis: dark ? shift(series, 0.16) : shift(series, -0.12, 0.02),
    muted: tintAtContrast(series, g, 2.8),
    rest: mixColor(g, series, dark ? 0.2 : 0.13),
    context: neutral(0.49, 0.38),
    grid: neutral(0.11, 0.14),
    zero: neutral(0.2, 0.24),
    goal: neutral(0.62, 0.6),
    label: neutral(0.5, 0.5),
    dim: mixColor(g, series, 0.38),
    track: mixColor(g, series, dark ? 0.24 : 0.16),
    callout: neutral(0.06, 0.12),
    ground: g,
    ink: k,
  };
}

/**
 * Up to five categorical hues for shares and stacks (purple, sky, green, amber, rose), ordered so lightness
 * alternates and neighbors stay apart.
 *
 * Searched, not rotated: the minimum ΔE_OK between any two is 0.108 under normal, protan, deutan and tritan
 * simulation (Machado 2009), and each clears 2.9:1 on light grounds and 3:1 on dark ones.
 */
export const CATEGORICAL = [
  oklch(0.54, 0.15, 305),
  oklch(0.66, 0.13, 245),
  oklch(0.5, 0.15, 135),
  oklch(0.66, 0.11, 75),
  oklch(0.58, 0.15, 0),
] as const;

export function categorical(count: number): string[] {
  return CATEGORICAL.slice(0, Math.min(Math.max(count, 0), 5));
}
