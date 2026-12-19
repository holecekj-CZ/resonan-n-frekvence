import { DarkTheme, DefaultTheme, type Theme } from "expo-router";
import { colorScheme, useColorScheme } from "nativewind";
import { type ColorValue, DynamicColorIOS, Platform, StyleSheet } from "react-native";

export { innerRadius, radius } from "./radius";

// Spacing steps in pt; the same names as the Tailwind spacing tokens.
export const space = { inline: 4, stack: 8, item: 12, inset: 16, margin: 20, group: 32, pause: 48, hero: 96 } as const;

// One device pixel: the width of every separator line (`border-hairline`, `h-hairline` in classes).
export const hairline = StyleSheet.hairlineWidth;

// Hex mirror of the RGB channels in global.css — change a token in both places.
// Idea: a chart recorder for your breath — paper, grid, one steady trace. Motion verb: trace.
export const palette = {
  light: {
    background: "#ffffff",
    foreground: "#101915",
    card: "#f2f5f3",
    cardForeground: "#101915",
    primary: "#0e7a58",
    primaryForeground: "#ffffff",
    secondary: "#e9eeeb",
    secondaryForeground: "#101915",
    muted: "#e9eeeb",
    mutedForeground: "#55615b",
    destructive: "#c62828",
    destructiveForeground: "#ffffff",
    border: "#e1e6e3",
    input: "#eef2ef",
  },
  dark: {
    background: "#0b120f",
    foreground: "#f1f5f3",
    card: "#151e1a",
    cardForeground: "#f1f5f3",
    primary: "#4cc79b",
    primaryForeground: "#06281c",
    secondary: "#1f2a25",
    secondaryForeground: "#f1f5f3",
    muted: "#1f2a25",
    mutedForeground: "#9daaa3",
    destructive: "#ff6b5e",
    destructiveForeground: "#1a0503",
    border: "#26322c",
    input: "#1f2a25",
  },
} as const;

// Signal tones of the strip: inhale is the grid green (primary), exhale the pen-ink blue at the same lightness.
export const signalPalette = {
  light: { inhale: "#0e7a58", exhale: "#3f5fa8", grid: "#cfe6db", gridStrong: "#a9d3c0", paper: "#f6faf8", warn: "#8a5200" },
  dark: { inhale: "#4cc79b", exhale: "#8fa8e8", grid: "#18342a", gridStrong: "#24503f", paper: "#0f1814", warn: "#f0b354" },
} as const;

export type ColorScheme = keyof typeof palette;
export type ThemeColors = (typeof palette)[ColorScheme];

// NativeWind's store is what `dark:` utilities read, so hook colors and utilities cannot disagree.
export function useAppColorScheme(): ColorScheme {
  return useColorScheme().colorScheme === "dark" ? "dark" : "light";
}

export function useThemeColors(): ThemeColors {
  return palette[useAppColorScheme()];
}

export function useSignalColors() {
  return signalPalette[useAppColorScheme()];
}

/**
 * A color with a light and a dark value, for style props on every platform (`DynamicColorIOS` throws on Android).
 *
 * iOS swaps it natively when the appearance changes. Android and web return the value for the scheme at the time
 * of the call, so call it while rendering a component that re-renders on a scheme change (one using `useThemeColors`).
 */
export function dynamicColor(light: string, dark: string): ColorValue {
  if (Platform.OS === "ios") return DynamicColorIOS({ light, dark });
  return colorScheme.get() === "dark" ? dark : light;
}

function navigationTheme(scheme: ColorScheme, base: Theme): Theme {
  const colors = palette[scheme];
  return {
    ...base,
    colors: {
      primary: colors.primary,
      background: colors.background,
      card: colors.card,
      text: colors.foreground,
      border: colors.border,
      notification: colors.destructive,
    },
  };
}

export const navigationThemes: Record<ColorScheme, Theme> = {
  light: navigationTheme("light", DefaultTheme),
  dark: navigationTheme("dark", DarkTheme),
};
