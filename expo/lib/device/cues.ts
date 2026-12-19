import { requireOptionalNativeModule } from "expo";
import type * as AudioModule from "expo-audio";
import * as Haptics from "expo-haptics";
import type * as SpeechModule from "expo-speech";
import { Platform } from "react-native";

import { formatPhaseLabelCs } from "@/lib/domain/pacer";
import type { BreathingPhase } from "@/lib/domain/types";

const Speech: typeof SpeechModule | null =
  Platform.OS === "web" || requireOptionalNativeModule("ExpoSpeech") ? require("expo-speech") : null;
const Audio: typeof AudioModule | null =
  Platform.OS === "web" || requireOptionalNativeModule("ExpoAudio") ? require("expo-audio") : null;

export interface CuePreferences {
  soundEnabled: boolean;
  voiceEnabled: boolean;
  hapticsEnabled: boolean;
}

export type VoiceStatus = "ok" | "no_czech_voice" | "unsupported";

type ToneName = "inhale" | "exhale" | "rest" | "hold";

const toneSources: Record<ToneName, number> = {
  inhale: require("../../assets/tones/inhale.wav"),
  exhale: require("../../assets/tones/exhale.wav"),
  rest: require("../../assets/tones/rest.wav"),
  hold: require("../../assets/tones/hold.wav"),
};

const players = new Map<ToneName, AudioModule.AudioPlayer>();

function playTone(name: ToneName): void {
  if (!Audio) return;
  try {
    let player = players.get(name);
    if (!player) {
      player = Audio.createAudioPlayer(toneSources[name]);
      players.set(name, player);
    }
    void player.seekTo(0).catch(() => {});
    player.play();
  } catch {
    // The tone is optional; the pacer keeps running without it.
  }
}

function speak(text: string): void {
  if (!Speech) return;
  try {
    void Speech.stop().catch(() => {});
    Speech.speak(text, { language: "cs-CZ", rate: 1, pitch: 1 });
  } catch {
    // Speech is optional.
  }
}

export function voiceAvailable(): boolean {
  return Speech !== null;
}

/** Speaks a confirmation at once, so the person hears that voice cues work before the test starts. */
export async function primeVoice(text: string): Promise<VoiceStatus> {
  if (!Speech) return "unsupported";
  speak(text);
  try {
    const voices = await Speech.getAvailableVoicesAsync();
    if (voices.length > 0 && !voices.some((v) => v.language.toLowerCase().replace("_", "-").startsWith("cs"))) {
      return "no_czech_voice";
    }
  } catch {
    // Unknown voice list: assume the default voice reads it.
  }
  return "ok";
}

export function playPhaseCue(phase: BreathingPhase, prefs: CuePreferences): void {
  if (prefs.soundEnabled) {
    playTone(phase === "inhale" ? "inhale" : phase === "exhale" ? "exhale" : phase === "rest" ? "rest" : "hold");
  }
  if (prefs.voiceEnabled) speak(formatPhaseLabelCs(phase));
  if (prefs.hapticsEnabled && Platform.OS !== "web") {
    const style =
      phase === "inhale"
        ? Haptics.ImpactFeedbackStyle.Heavy
        : phase === "exhale"
          ? Haptics.ImpactFeedbackStyle.Medium
          : Haptics.ImpactFeedbackStyle.Light;
    Haptics.impactAsync(style).catch(() => {});
  }
}
