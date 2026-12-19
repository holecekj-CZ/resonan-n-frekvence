import type { ComponentType } from "react";

import { tick } from "@/lib/haptics";
import { useReduceMotion } from "@/lib/motion";
import { useAppColorScheme, useThemeColors } from "@/lib/theme";

import * as Kit from "./kit";
import { TrendChart as Trend } from "./TrendChart";

export * from "./kit";
export type { TrendBand, TrendChartProps, TrendPoint } from "./TrendChart";

/** Hands a chart the app's colors, scheme, Reduce Motion setting and tick haptic. */
function inApp<P extends object>(Chart: ComponentType<P>) {
  return function AppChart(props: P) {
    const colors = useThemeColors();
    const scheme = useAppColorScheme();
    const reduceMotion = useReduceMotion();
    return (
      <Kit.ChartsProvider value={{ colors, scheme, reduceMotion, tick }}>
        <Chart {...props} />
      </Kit.ChartsProvider>
    );
  };
}

export const BarChart = inApp(Kit.BarChart);
export const Sparkline = inApp(Kit.Sparkline);
export const TrendChart = inApp(Trend);
