import { requireOptionalNativeModule } from "expo";
import type * as KeepAwakeModule from "expo-keep-awake";
import { Platform } from "react-native";

const KeepAwake: typeof KeepAwakeModule | null =
  Platform.OS === "web" || requireOptionalNativeModule("ExpoKeepAwake") ? require("expo-keep-awake") : null;

const TAG = "mereni";

/** The screen must stay on for the whole test: the pacer is followed by eye. */
export function keepScreenOn(on: boolean): void {
  if (!KeepAwake) return;
  if (on) void KeepAwake.activateKeepAwakeAsync(TAG).catch(() => {});
  else void KeepAwake.deactivateKeepAwake(TAG).catch(() => {});
}

export const keepAwakeAvailable = KeepAwake !== null;
