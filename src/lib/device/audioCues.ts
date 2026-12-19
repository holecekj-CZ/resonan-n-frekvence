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
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (Ctx) {
      audioCtx = new Ctx();
    }
  }
  if (audioCtx && audioCtx.state === "suspended") {
    void audioCtx.resume();
  }
  return audioCtx;
}

export type VoiceStatus = "ok" | "no_czech_voice" | "unsupported";

let czechVoice: SpeechSynthesisVoice | null = null;
// Held at module level: Chrome can drop an utterance that nothing references before it is spoken.
let activeUtterance: SpeechSynthesisUtterance | null = null;
let pendingSpeakTimer: number | null = null;

function getSynth(): SpeechSynthesis | null {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return null;
  return window.speechSynthesis;
}

/** Voices load asynchronously; returns how many the browser has listed so far. */
function refreshCzechVoice(synth: SpeechSynthesis): number {
  const voices = synth.getVoices();
  czechVoice =
    voices.find((v) => v.lang.toLowerCase().replace("_", "-").startsWith("cs") && v.localService) ??
    voices.find((v) => v.lang.toLowerCase().replace("_", "-").startsWith("cs")) ??
    null;
  return voices.length;
}

function speak(text: string): void {
  const synth = getSynth();
  if (!synth) return;
  try {
    if (!czechVoice) refreshCzechVoice(synth);
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = czechVoice?.lang ?? "cs-CZ";
    if (czechVoice) utter.voice = czechVoice;
    utter.rate = 1;
    utter.volume = 1;
    const release = () => {
      if (activeUtterance === utter) activeUtterance = null;
    };
    utter.onend = release;
    utter.onerror = release;

    if (pendingSpeakTimer !== null) {
      window.clearTimeout(pendingSpeakTimer);
      pendingSpeakTimer = null;
    }
    const start = () => {
      pendingSpeakTimer = null;
      activeUtterance = utter;
      if (synth.paused) synth.resume();
      synth.speak(utter);
    };

    // cancel() immediately followed by speak() silently drops the new utterance in Chrome
    // (always on Android), so cancel only when something is still playing and then wait briefly.
    if (synth.speaking || synth.pending) {
      synth.cancel();
      pendingSpeakTimer = window.setTimeout(start, 120);
    } else {
      start();
    }
  } catch {
    // Speech synthesis optional
  }
}

/**
 * Call from a tap (switch, start button): browsers only allow speech after a user gesture,
 * and the spoken confirmation lets the user hear that voice cues work before the test.
 */
export function primeVoice(text: string): VoiceStatus {
  const synth = getSynth();
  if (!synth) return "unsupported";
  const voiceCount = refreshCzechVoice(synth);
  if (voiceCount === 0 && "onvoiceschanged" in synth) {
    synth.onvoiceschanged = () => refreshCzechVoice(synth);
  }
  speak(text);
  return voiceCount > 0 && !czechVoice ? "no_czech_voice" : "ok";
}

export function playPhaseCue(phase: BreathingPhase, prefs: CuePreferences): void {
  if (prefs.soundEnabled) {
    const ctx = getAudioContext();
    if (ctx) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const freq =
        phase === "inhale" ? 440 : phase === "exhale" ? 330 : phase === "rest" ? 523.25 : 392;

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

  if (prefs.voiceEnabled) speak(formatPhaseLabelCs(phase));

  if (prefs.hapticsEnabled && typeof navigator !== "undefined" && "vibrate" in navigator) {
    try {
      navigator.vibrate(phase === "inhale" ? [45] : phase === "exhale" ? [25, 30, 25] : [60]);
    } catch {
      // Vibration API optional
    }
  }
}
