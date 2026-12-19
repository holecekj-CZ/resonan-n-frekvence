export const SOFTWARE_VERSION = "1.1.0-android";

/**
 * Version of the evaluation method. Bump when the analysis math changes so stored
 * evaluations can be recomputed from the immutable raw RR data.
 * 2 = phase coherence, extrema-based peak-to-trough, full-length periodogram,
 *     missed-beat splitting, adaptive jump threshold.
 */
export const ANALYSIS_VERSION = 2;

export type ConnectionState =
  | "disconnected"
  | "scanning"
  | "connecting"
  | "connected"
  | "streaming"
  | "interrupted"
  | "error";

/** "simulator" remains only so recordings saved by earlier versions still load. */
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

export type CorrectionType =
  | "none"
  | "interpolated"
  /** One over-long raw interval rebuilt as `splitCount` equal beats (missed beat). */
  | "split"
  | "excluded"
  | "manual_flagged"
  | "manual_cleared";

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
  /**
   * Set only for a rebuilt missed beat: the raw interval stands for this many consecutive
   * beats, each `cleanedRR` long, so the time axis and the beat count are both preserved.
   */
  splitCount?: number;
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
  /**
   * Upper limit the sudden-change threshold may rise to where the local RR swing is large
   * and the beat fits the shape of a smooth wave. Missing on recordings from older versions.
   */
  adaptiveJumpMaxPercent?: number;
}

export interface ScoringWeights {
  peakToTroughHr: number;
  lfPower: number;
  dominantLfPeak: number;
  spectralProminence: number;
  /** Peak pacer-to-HR cross-correlation. Missing on recordings from older versions. */
  phaseCoherence?: number;
  /** Closeness of the pacer-to-HR phase to 0 degrees, gated by coherence. */
  phaseSynchrony?: number;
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
  /** Extrema-based detection: times relative to the first analysed beat. */
  peakTimeSec?: number;
  troughTimeSec?: number;
  /** Peak-to-peak duration of this cycle. */
  periodSeconds?: number;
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
  /** "extrema" = cycles found from real HR peaks and troughs; missing = older fixed windows. */
  method?: "extrema";
}

export interface PhaseCoherenceMetrics {
  /** Peak normalized cross-correlation between pacer level and heart rate, 0..1. */
  coherence: number;
  /** Lag at the peak; positive = heart rate follows the pacer. */
  lagSeconds: number;
  /** The same lag as a share of the breathing cycle, -180..180 degrees. */
  phaseDegrees: number;
  /** Seconds of signal the correlation used (pauses left out). */
  analyzedSeconds: number;
  limitations: string[];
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
  windowType?: "hann";
  segmentCount?: number;
  segmentLengthSeconds?: number;
}

export interface EpochAnalysisResult {
  epochId: string;
  breathingRateBpm: number;
  analyzedDurationSeconds: number;
  quality: EpochQualityMetrics;
  timeDomain: TimeDomainMetrics;
  oscillation: OscillationMetrics;
  spectral: SpectralMetrics;
  /** Null when the pacer timeline could not be rebuilt; missing on older evaluations. */
  phase?: PhaseCoherenceMetrics | null;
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
  /** Missing on evaluations stored before versioning was added. */
  analysisVersion?: number;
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
  /** Legacy marker: true only on recordings saved by earlier versions with the removed simulator. */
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

export const DEFAULT_ARTIFACT_THRESHOLDS: ArtifactThresholds = {
  minRrMs: 300,
  maxRrMs: 2000,
  maxSuddenChangePercent: 20,
  bleGapMultiplier: 1.85,
  adaptiveJumpMaxPercent: 30,
};

export const DEFAULT_SCORING_WEIGHTS: Required<ScoringWeights> = {
  peakToTroughHr: 0.22,
  lfPower: 0.15,
  dominantLfPeak: 0.1,
  spectralProminence: 0.1,
  phaseCoherence: 0.12,
  phaseSynchrony: 0.05,
  oscillationRegularity: 0.09,
  cycleStability: 0.06,
  signalQuality: 0.06,
  validCycleAdequacy: 0.05,
};

export const DEFAULT_ANALYSIS_CONFIG: AnalysisConfig = {
  thresholds: DEFAULT_ARTIFACT_THRESHOLDS,
  weights: DEFAULT_SCORING_WEIGHTS,
  resamplingHz: 4,
  minQualityScore: 60,
  minValidCycles: 5,
};