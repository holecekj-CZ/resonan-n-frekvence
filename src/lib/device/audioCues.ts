import type { BreathingPhase } from "@/lib/domain/types";
import { formatPhaseLabelCs } from "@/lib/domain/pacer";

export interface CuePreferences {
  soundEnabled: boolean;
  voiceEnabled: boolean;
  hapticsEnabled: boolean;
}

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!audioCtx) {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (Ctx) {
      audioCtx = new Ctx();
    }
  }
  if (audioCtx && audioCtx.state === "suspended") {
    void audioCtx.resume();
  }
  return audioCtx;
}

export function playPhaseCue(phase: BreathingPhase, prefs: CuePreferences): void {
  if (prefs.soundEnabled) {
    const ctx = getAudioContext();
    if (ctx) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const freq =
        phase === "inhale"
          ? 440
          : phase === "exhale"
            ? 330
            : phase === "rest"
              ? 523.25
              : 392;

      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      gain.gain.setValueAtTime(0.001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.14, ctx.currentTime + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.28);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.3);
    }
  }

  if (prefs.voiceEnabled && typeof window !== "undefined" && "speechSynthesis" in window) {
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(formatPhaseLabelCs(phase));
      utter.lang = "cs-CZ";
      utter.rate = 0.95;
      utter.volume = 0.85;
      window.speechSynthesis.speak(utter);
    } catch {
      // Speech synthesis optional
    }
  }

  if (prefs.hapticsEnabled && typeof navigator !== "undefined" && "vibrate" in navigator) {
    try {
      navigator.vibrate(phase === "inhale" ? [45] : phase === "exhale" ? [25, 30, 25] : [60]);
    } catch {
      // Vibration API optional
    }
  }
}