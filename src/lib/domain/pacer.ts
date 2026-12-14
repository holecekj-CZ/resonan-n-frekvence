import type { BreathingPhase, EpochConfig, ProtocolConfig } from "./types";

export interface CyclePhaseSegment {
  phase: Exclude<BreathingPhase, "rest">;
  durationSeconds: number;
  startOffsetSeconds: number;
  endOffsetSeconds: number;
}

export interface CyclePlan {
  breathingRateBpm: number;
  cycleDurationSeconds: number;
  inhaleDurationSeconds: number;
  holdAfterInhaleSeconds: number;
  exhaleDurationSeconds: number;
  holdAfterExhaleSeconds: number;
  segments: CyclePhaseSegment[];
}

export interface PacerTickState {
  phase: Exclude<BreathingPhase, "rest">;
  cycleIndex: number;
  phaseElapsedSeconds: number;
  phaseRemainingSeconds: number;
  phaseDurationSeconds: number;
  phaseProgress: number; // 0..1
  /** Visual circle scale 0 (fully exhaled) .. 1 (fully inhaled) */
  circleLevel: number;
}

/**
 * Computes exact breathing cycle phase durations so that the sum of all phases
 * equals 60 / breathingRateBpm.
 */
export function computeCyclePlan(
  breathingRateBpm: number,
  inhaleRatio: number,
  exhaleRatio: number,
  holdAfterInhaleSeconds = 0,
  holdAfterExhaleSeconds = 0,
): CyclePlan {
  if (!Number.isFinite(breathingRateBpm) || breathingRateBpm <= 0) {
    throw new Error("Dechová frekvence musí být kladné číslo.");
  }

  const cycleDurationSeconds = 60 / breathingRateBpm;
  const safeHoldIn = Math.max(0, holdAfterInhaleSeconds);
  const safeHoldOut = Math.max(0, holdAfterExhaleSeconds);
  const totalHold = safeHoldIn + safeHoldOut;

  if (totalHold >= cycleDurationSeconds * 0.8) {
    throw new Error("Součet zádrží nesmí přesáhnout 80 % délky dechového cyklu.");
  }

  const activeDuration = cycleDurationSeconds - totalHold;
  const ratioSum = Math.max(0.001, inhaleRatio + exhaleRatio);
  const inhaleDurationSeconds = activeDuration * (inhaleRatio / ratioSum);
  const exhaleDurationSeconds = activeDuration * (exhaleRatio / ratioSum);

  const segments: CyclePhaseSegment[] = [];
  let cursor = 0;

  segments.push({
    phase: "inhale",
    durationSeconds: inhaleDurationSeconds,
    startOffsetSeconds: cursor,
    endOffsetSeconds: cursor + inhaleDurationSeconds,
  });
  cursor += inhaleDurationSeconds;

  if (safeHoldIn > 0) {
    segments.push({
      phase: "hold_after_inhale",
      durationSeconds: safeHoldIn,
      startOffsetSeconds: cursor,
      endOffsetSeconds: cursor + safeHoldIn,
    });
    cursor += safeHoldIn;
  }

  segments.push({
    phase: "exhale",
    durationSeconds: exhaleDurationSeconds,
    startOffsetSeconds: cursor,
    endOffsetSeconds: cursor + exhaleDurationSeconds,
  });
  cursor += exhaleDurationSeconds;

  if (safeHoldOut > 0) {
    segments.push({
      phase: "hold_after_exhale",
      durationSeconds: safeHoldOut,
      startOffsetSeconds: cursor,
      endOffsetSeconds: cursor + safeHoldOut,
    });
    cursor += safeHoldOut;
  }

  return {
    breathingRateBpm,
    cycleDurationSeconds,
    inhaleDurationSeconds,
    holdAfterInhaleSeconds: safeHoldIn,
    exhaleDurationSeconds,
    holdAfterExhaleSeconds: safeHoldOut,
    segments,
  };
}

/**
 * Pure monotonic-time pacer evaluator. Decoupled from UI refresh rate.
 */
export function evaluatePacerAtMs(elapsedMs: number, plan: CyclePlan): PacerTickState {
  const safeElapsedSec = Math.max(0, elapsedMs / 1000);
  const cycleIndex = Math.floor(safeElapsedSec / plan.cycleDurationSeconds);
  const posInCycle = safeElapsedSec - cycleIndex * plan.cycleDurationSeconds;

  let activeSeg = plan.segments[0]!;
  for (const seg of plan.segments) {
    if (posInCycle >= seg.startOffsetSeconds && posInCycle < seg.endOffsetSeconds) {
      activeSeg = seg;
      break;
    }
    if (posInCycle >= seg.endOffsetSeconds) {
      activeSeg = seg;
    }
  }

  const phaseElapsedSeconds = Math.max(0, posInCycle - activeSeg.startOffsetSeconds);
  const phaseDurationSeconds = activeSeg.durationSeconds;
  const phaseRemainingSeconds = Math.max(0, phaseDurationSeconds - phaseElapsedSeconds);
  const phaseProgress =
    phaseDurationSeconds > 0 ? Math.min(1, phaseElapsedSeconds / phaseDurationSeconds) : 1;

  // Smooth cosine easing for physiological breathing curve
  const eased = 0.5 - 0.5 * Math.cos(Math.PI * phaseProgress);

  let circleLevel = 0;
  switch (activeSeg.phase) {
    case "inhale":
      circleLevel = eased;
      break;
    case "hold_after_inhale":
      circleLevel = 1;
      break;
    case "exhale":
      circleLevel = 1 - eased;
      break;
    case "hold_after_exhale":
      circleLevel = 0;
      break;
  }

  return {
    phase: activeSeg.phase,
    cycleIndex,
    phaseElapsedSeconds,
    phaseRemainingSeconds,
    phaseDurationSeconds,
    phaseProgress,
    circleLevel,
  };
}

export interface ValidationResult {
  errors: string[];
  warnings: string[];
}

export function validateEpochConfig(epoch: EpochConfig): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!Number.isFinite(epoch.breathingRateBpm) || epoch.breathingRateBpm <= 0) {
    errors.push("Dechová frekvence musí být kladné číslo.");
  } else {
    if (epoch.breathingRateBpm < 2.0 || epoch.breathingRateBpm > 20.0) {
      errors.push("Frekvence mimo technicky přípustný rozsah (2,0–20,0 BPM).");
    } else if (epoch.breathingRateBpm < 3.0) {
      warnings.push(
        `Frekvence ${epoch.breathingRateBpm.toFixed(2)} BPM je velmi nízká (< 3,0 BPM) — sledujte subjektivní pohodu a zvažte delší analytickou fázi.`,
      );
    } else if (epoch.breathingRateBpm > 9.0) {
      warnings.push(
        `Frekvence ${epoch.breathingRateBpm.toFixed(2)} BPM leží nad obvyklým LF rezonančním pásmem (0,04–0,15 Hz).`,
      );
    }
  }

  if (epoch.totalDurationSeconds <= 0) {
    errors.push("Celková délka epochy musí být větší než 0 s.");
  }
  if (epoch.adaptationDurationSeconds < 0) {
    errors.push("Adaptační fáze nemůže být záporná.");
  }
  const analysisDuration = epoch.totalDurationSeconds - epoch.adaptationDurationSeconds;
  if (analysisDuration <= 0) {
    errors.push("Analytická fáze (celkem minus adaptace) musí být kladná.");
  } else if (analysisDuration < 90) {
    warnings.push(
      `Analytická fáze (${analysisDuration} s) je krátká pro spolehlivé LF spektrální rozlišení.`,
    );
  }

  if (epoch.inhaleRatio <= 0 || epoch.exhaleRatio <= 0) {
    errors.push("Poměr nádechu a výdechu musí mít kladné hodnoty.");
  }

  if (epoch.holdAfterInhaleSeconds < 0 || epoch.holdAfterExhaleSeconds < 0) {
    errors.push("Délky zádrží nemohou být záporné.");
  } else if (epoch.holdAfterInhaleSeconds > 3 || epoch.holdAfterExhaleSeconds > 3) {
    warnings.push("Delší zádrže dechu mohou ovlivnit přirozenou RSA modulaci a komfort.");
  }

  return { errors, warnings };
}

export function validateProtocolConfig(protocol: ProtocolConfig): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!protocol.name.trim()) {
    errors.push("Protokol musí mít název.");
  }
  if (protocol.epochs.length === 0) {
    errors.push("Protokol musí obsahovat alespoň jednu epochu.");
  }

  const seenFreqs = new Set<string>();
  const analysisDurations: number[] = [];

  for (const ep of protocol.epochs) {
    const res = validateEpochConfig(ep);
    errors.push(...res.errors);
    warnings.push(...res.warnings);
    const key = ep.breathingRateBpm.toFixed(3);
    if (seenFreqs.has(key)) {
      warnings.push(`Frekvence ${ep.breathingRateBpm.toFixed(2)} BPM se v protokolu opakuje.`);
    }
    seenFreqs.add(key);
    analysisDurations.push(ep.totalDurationSeconds - ep.adaptationDurationSeconds);
  }

  if (analysisDurations.length >= 2) {
    const minDur = Math.min(...analysisDurations);
    const maxDur = Math.max(...analysisDurations);
    if (minDur > 0 && maxDur / minDur >= 1.5) {
      warnings.push(
        "Epochy mají výrazně rozdílné délky analytické fáze — spektrální srovnání bude opatřeno metodickým upozorněním.",
      );
    }
  }

  return { errors, warnings };
}

export function computeProtocolTotalDurationSeconds(protocol: ProtocolConfig): number {
  return protocol.epochs.reduce((acc, ep, idx) => {
    const recovery = idx < protocol.epochs.length - 1 ? Math.max(0, ep.recoveryAfterSeconds) : 0;
    return acc + ep.totalDurationSeconds + recovery;
  }, 0);
}

export function formatDurationCs(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins === 0) return `${secs} s`;
  if (secs === 0) return `${mins} min`;
  return `${mins} min ${secs} s`;
}

export function formatPhaseLabelCs(phase: BreathingPhase): string {
  switch (phase) {
    case "inhale":
      return "Nádech";
    case "hold_after_inhale":
      return "Zádrž po nádechu";
    case "exhale":
      return "Výdech";
    case "hold_after_exhale":
      return "Zádrž po výdechu";
    case "rest":
      return "Odpočinek";
  }
}