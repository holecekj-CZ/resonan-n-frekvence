import type { AndroidSymbol, SFSymbol } from "expo-symbols";

import { palette } from "./theme";

export interface AppTab {
  name: string;
  title: string;
  sf: { default: SFSymbol; selected: SFSymbol };
  md: AndroidSymbol;
  web: AndroidSymbol;
}

// The owner's order: Zařízení, Měření, Historie, Protokoly, Nápověda. The app opens on Zařízení.
export const tabs: AppTab[] = [
  { name: "index", title: "Zařízení", sf: { default: "dot.radiowaves.left.and.right", selected: "dot.radiowaves.left.and.right" }, md: "bluetooth", web: "bluetooth" },
  { name: "measure", title: "Měření", sf: { default: "wind", selected: "wind" }, md: "air", web: "air" },
  { name: "history", title: "Historie", sf: { default: "clock.arrow.circlepath", selected: "clock.arrow.circlepath" }, md: "history", web: "history" },
  { name: "protocols", title: "Protokoly", sf: { default: "slider.horizontal.3", selected: "slider.horizontal.3" }, md: "tune", web: "tune" },
  { name: "help", title: "Nápověda", sf: { default: "questionmark.circle", selected: "questionmark.circle.fill" }, md: "help", web: "help" },
];

export const accent = palette.light.primary;
export const accentDark = palette.dark.primary;
export const accentTint = "#cfe6db";
export const accentTintDark = "#24503f";
