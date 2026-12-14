export const SOFTWARE_VERSION = "1.0.0-web";

export type ConnectionState =
  | "disconnected"
  | "scanning"
  | "connecting"
  | "connected"
  | "streaming"
  | "interrupted"
  | "error";

export type DeviceSource = "polar_h10" | "simulator";

export type BreathingPhase =
  | "inhale"
  | "hold_after_inhale"
  | "exhale"
  | "hold_after_exhale"
  | "rest";

export type EpochPhaseType = "adaptation" | "analysis" | "rest";

export type SessionStatus =
  | "in_progress"
  | "completed"
  | "interrupted";

export type EpochStatus =
  | "pending"
  | "completed"
  | "skipped"
  | "interrupted";

export type ArtifactType =
  | "out_of_bounds"
  | "sudden_jump"
  | "missed_beat"
  | "double_beat"
  | "ectopic_candidate"
  | "ble_gap"
  | "manual";

export type CorrectionType = "none" | "interpolated" | "excluded" | "manual_flagged" | "manual_cleared";

export interface EpochConfig {
  id: string;
  sequenceNumber: number;
  breathingRateBpm: number;
  totalDurationSeconds: number;
  adaptationDurationSeconds: number;
  inhaleRatio: number; // e.g. 40 (%)
  exhaleRatio: number; // e.g. 60 (%)
  holdAfterInhaleSeconds: number;
  holdAfterExhaleSeconds: number;
  recoveryAfterSeconds: number;
}

export interface ProtocolConfig {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  defaultInhaleRatio: number;
  defaultExhaleRatio: number;
  defaultRecoveryDuration: number;
  orderMode: "manual" | "ascending" | "descending" | "randomized";
  epochs: EpochConfig[];
}

export interface RRIntervalRecord {
  id: string;
  sessionId: string;
  epochId: string;
  phaseType: EpochPhaseType;
  sequenceNumber: number;
  /** Reconstructed monotonic timestamp in ms relative to session start */
  timestampMs: number;
  /** Original raw value in 1/1024 s ticks (exact BLE unit) */
  rawRR1024: number;
  /** Converted raw RR in milliseconds (immutable) */
  rrMilliseconds: number;
  /** Cleaned NN interval in milliseconds (null if excluded) */
  cleanedRR: number | null;
  packetBatchId: number;
  artifactFlag: boolean;
  artifactType: ArtifactType | null;
  correctionType: CorrectionType;
  correctionReason: string | null;
  manualOverride: "flagged" | "cleared" | null;
}

export interface ArtifactEvent {
  id: string;
  epochId: string;
  rrSequenceNumber: number;
  timestampMs: number;
  artifactType: ArtifactType;
  severity: "low" | "medium" | "high";
  description: string;
}

export interface DeviceConnectionEvent {
  id: string;
  sessionId: string;
  timestampMs: number;
  isoTime: string;
  eventType:
    | "connected"
    | "streaming_started"
    | "disconnected"
    | "reconnecting"
    | "reconnected"
    | "error"
    | "paused"
    | "resumed"
    | "epoch_skipped"
    | "epoch_repeated"
    | "aborted";
  description: string;
}

export interface PhaseEvent {
  id: string;
  epochId: string;
  timestampMs: number;
  phase: BreathingPhase;
  plannedDurationSeconds: number;
  actualDurationSeconds: number;
}

export interface EpochRecord {
  id: string;
  sessionId: string;
  sequenceNumber: number;
  breathingRateBpm: number;
  totalDurationSeconds: number;
  adaptationDurationSeconds: number;
  analysisDurationSeconds: number;
  inhaleDurationSeconds: number;
  exhaleDurationSeconds: number;
  holdAfterInhaleSeconds: number;
  holdAfterExhaleSeconds: number;
  startTimestampMs: number;
  endTimestampMs: number | null;
  status: EpochStatus;
  qualityScore: number;
}

export interface ArtifactThresholds {
  minRrMs: number;
  maxRrMs: number;
  maxSuddenChangePercent: number;
  bleGapMultiplier: number;
}

export interface ScoringWeights {
  peakToTroughHr: number;
  lfPower: number;
  dominantLfPeak: number;
  spectralProminence: number;
  oscillationRegularity: number;
  cycleStability: number;
  signalQuality: number;
  validCycleAdequacy: number;
}

export interface AnalysisConfig {
  thresholds: ArtifactThresholds;
  weights: ScoringWeights;
  resamplingHz: number;
  minQualityScore: number;
  minValidCycles: number;
}

export interface EpochQualityMetrics {
  totalReceivedRR: number;
  validNNCount: number;
  suspectCount: number;
  artifactPercentage: number;
  dropoutCount: number;
  usableDurationSeconds: number;
  plannedDurationSeconds: number;
  completenessPercent: number;
  qualityScore: number; // 0-100
  sufficientForConclusion: boolean;
  warnings: string[];
}

export interface TimeDomainMetrics {
  meanRR: number; // ms
  meanHR: number; // BPM
  minHR: number; // BPM
  maxHR: number; // BPM
  sdnn: number; // ms
  rmssd: number; // ms
}

export interface CycleOscillationDetail {
  cycleIndex: number;
  minHR: number;
  maxHR: number;
  amplitudeHR: number;
  sampleCount: number;
  valid: boolean;
}

export interface OscillationMetrics {
  meanPeakToTroughHR: number; // BPM
  medianPeakToTroughHR: number; // BPM
  stdAmplitudeHR: number; // BPM
  cvAmplitudePercent: number; // %
  validCycleCount: number;
  totalCycleCount: number;
  regularityScore: number; // 0-100
  cycles: CycleOscillationDetail[];
}

export interface SpectralPoint {
  frequencyHz: number;
  powerMs2Hz: number;
}

export interface SpectralMetrics {
  method: "welch_fft";
  resamplingHz: number;
  frequencyResolutionHz: number;
  analyzedDurationSeconds: number;
  lfPowerMs2: number; // 0.04 - 0.15 Hz
  hfPowerMs2: number; // 0.15 - 0.40 Hz
  lfHfRatio: number | null;
  dominantLfFrequencyHz: number;
  dominantLfFrequencyBpm: number;
  dominantPeakPowerMs2Hz: number;
  spectralPeakProminence: number;
  peakWidthFwhmHz: number;
  frequencyStabilityScore: number; // 0-100
  psd: SpectralPoint[];
  limitations: string[];
}

export interface EpochAnalysisResult {
  epochId: string;
  breathingRateBpm: number;
  analyzedDurationSeconds: number;
  quality: EpochQualityMetrics;
  timeDomain: TimeDomainMetrics;
  oscillation: OscillationMetrics;
  spectral: SpectralMetrics;
  compositeScore: number; // 0-100
  normalizedCriteria: Record<string, number>;
}

export interface ResonanceEvaluation {
  candidateFrequencyBpm: number | null;
  candidateEpochId: string | null;
  runnerUpFrequencyBpm: number | null;
  runnerUpEpochId: string | null;
  confidence: "high" | "medium" | "low" | "insufficient";
  uncertaintyBpm: number | null;
  selectionReasons: string[];
  warnings: string[];
  epochResults: EpochAnalysisResult[];
  weightsUsed: ScoringWeights;
  unequalEpochLengthsDetected: boolean;
  edgeOfRangeWarning: "lower" | "upper" | null;
}

export interface SessionRecord {
  id: string;
  dateTimeIso: string;
  durationSeconds: number;
  status: SessionStatus;
  protocolId: string;
  protocolSnapshot: ProtocolConfig;
  deviceId: string;
  deviceName: string;
  deviceSource: DeviceSource;
  isSimulated: boolean;
  notes: string;
  softwareVersion: string;
  epochs: EpochRecord[];
  rrIntervals: RRIntervalRecord[];
  artifactEvents: ArtifactEvent[];
  connectionEvents: DeviceConnectionEvent[];
  phaseEvents: PhaseEvent[];
  analysisConfig: AnalysisConfig;
  evaluation: ResonanceEvaluation | null;
}

export interface SimulatorSettings {
  baselineHrBpm: number;
  trueResonanceBpm: number;
  maxRsaAmplitudeBpm: number;
  noiseLevelMs: number;
  artifactProbability: number; // 0..0.15
  dropoutProbability: number; // 0..0.05
  hrDriftBpmPerMin: number;
  activeBreathingBpm: number;
}

export const DEFAULT_ARTIFACT_THRESHOLDS: ArtifactThresholds = {
  minRrMs: 300,
  maxRrMs: 2000,
  maxSuddenChangePercent: 20,
  bleGapMultiplier: 1.85,
};

export const DEFAULT_SCORING_WEIGHTS: ScoringWeights = {
  peakToTroughHr: 0.25,
  lfPower: 0.18,
  dominantLfPeak: 0.12,
  spectralProminence: 0.12,
  oscillationRegularity: 0.11,
  cycleStability: 0.08,
  signalQuality: 0.08,
  validCycleAdequacy: 0.06,
};

export const DEFAULT_ANALYSIS_CONFIG: AnalysisConfig = {
  thresholds: DEFAULT_ARTIFACT_THRESHOLDS,
  weights: DEFAULT_SCORING_WEIGHTS,
  resamplingHz: 4,
  minQualityScore: 60,
  minValidCycles: 5,
};