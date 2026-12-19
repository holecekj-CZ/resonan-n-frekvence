import { createContext, useContext } from "react";
import { useColorScheme } from "react-native";
import { useReducedMotion } from "react-native-reanimated";

import type { Scheme } from "./tones";

/** The app colours every chart tone is derived from. */
export type ChartColors = { primary: string; background: string; foreground: string; mutedForeground: string };

/** What the charts take from the app. A field left unset keeps the default named on it. */
export type ChartsConfig = {
  /** Default: the Lovable Expo template's palette for the scheme. */
  colors?: ChartColors;
  /** Default: the system colour scheme. */
  scheme?: Scheme;
  /** Default: Reanimated's `useReducedMotion()`, read once at launch. */
  reduceMotion?: boolean;
  /** The haptic for one scrub step. Default: none. */
  tick?: () => void;
};

const palette: Record<Scheme, ChartColors> = {
  light: { primary: "#0040dd", background: "#f2f2f7", foreground: "#000000", mutedForeground: "#5c5c61" },
  dark: { primary: "#409cff", background: "#000000", foreground: "#ffffff", mutedForeground: "#98989d" },
};

const noTick = () => {};

const ChartsContext = createContext<ChartsConfig>({});

/** Set once near the root of the app: `<ChartsProvider value={{ colors, scheme, reduceMotion, tick }}>`. */
export const ChartsProvider = ChartsContext.Provider;

export function useAppColorScheme(): Scheme {
  const system = useColorScheme();
  return useContext(ChartsContext).scheme ?? (system === "dark" ? "dark" : "light");
}

export function useThemeColors(): ChartColors {
  const scheme = useAppColorScheme();
  return useContext(ChartsContext).colors ?? palette[scheme];
}

export function useReduceMotion(): boolean {
  const atLaunch = useReducedMotion();
  return useContext(ChartsContext).reduceMotion ?? atLaunch;
}

export function useTick(): () => void {
  return useContext(ChartsContext).tick ?? noTick;
}
