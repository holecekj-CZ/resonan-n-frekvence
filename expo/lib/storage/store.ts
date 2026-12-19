import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSyncExternalStore } from "react";

import type { ProtocolConfig, SessionRecord } from "@/lib/domain/types";

import { deleteRecord, readRecord, writeRecord } from "./files";

const PROTOCOLS_KEY = "rezonance_hrv_protocols_v1";
const INDEX_KEY = "rezonance_hrv_session_index_v1";
const CHECKPOINT_META_KEY = "rezonance_hrv_checkpoint_meta_v1";
const PREFS_KEY = "rezonance_hrv_prefs_v1";
const CHECKPOINT_FILE = "nedokoncene";

/** What the history list shows; the full measurement (raw RR data) stays in its own file. */
export interface SessionSummary {
  id: string;
  dateTimeIso: string;
  protocolId: string;
  protocolName: string;
  status: SessionRecord["status"];
  deviceName: string;
  isSimulated: boolean;
  epochCount: number;
  rrCount: number;
  candidateBpm: number | null;
  confidence: string | null;
  amplitudeHr: number | null;
  lfPower: number | null;
  sdnn: number | null;
  rmssd: number | null;
  quality: number | null;
}

export interface CheckpointMeta {
  dateTimeIso: string;
  rrCount: number;
}

export type PacerType = "circle" | "curve";

export interface Prefs {
  pacerType: PacerType;
  soundEnabled: boolean;
  voiceEnabled: boolean;
  hapticsEnabled: boolean;
  lastProtocolId: string | null;
}

interface StoreState {
  hydrated: boolean;
  protocols: ProtocolConfig[];
  sessions: SessionSummary[];
  checkpoint: CheckpointMeta | null;
  prefs: Prefs;
}

const DEFAULT_PREFS: Prefs = {
  pacerType: "circle",
  soundEnabled: true,
  voiceEnabled: false,
  hapticsEnabled: false,
  lastProtocolId: null,
};

let state: StoreState = {
  hydrated: false,
  protocols: [],
  sessions: [],
  checkpoint: null,
  prefs: DEFAULT_PREFS,
};

const listeners = new Set<() => void>();

function setState(patch: Partial<StoreState>) {
  state = { ...state, ...patch };
  listeners.forEach((fn) => fn());
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function useStore(): StoreState {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => state,
  );
}

export function getStore(): StoreState {
  return state;
}

function epoch(bpm: number, n: number) {
  return {
    id: `ep-ex-${n}`,
    sequenceNumber: n,
    breathingRateBpm: bpm,
    totalDurationSeconds: 180,
    adaptationDurationSeconds: 30,
    inhaleRatio: 40,
    exhaleRatio: 60,
    holdAfterInhaleSeconds: 0,
    holdAfterExhaleSeconds: 0,
    recoveryAfterSeconds: 60,
  };
}

export function createStarterProtocols(): ProtocolConfig[] {
  const now = new Date().toISOString();
  return [
    {
      id: "proto-example-standard",
      name: "Ukázkový protokol (pomalé dýchání)",
      description: "Ukázková šablona — tempa, délku adaptace i analytické fáze lze libovolně upravit.",
      createdAt: now,
      updatedAt: now,
      defaultInhaleRatio: 40,
      defaultExhaleRatio: 60,
      defaultRecoveryDuration: 60,
      orderMode: "manual",
      epochs: [epoch(5.5, 1), epoch(5.0, 2), epoch(4.5, 3), epoch(4.0, 4)],
    },
  ];
}

function parse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

let hydrating: Promise<void> | null = null;

/** Reads the saved protocols, the list of measurements and the preferences once, at launch. */
export function hydrateStore(): Promise<void> {
  hydrating ??= (async () => {
    try {
      const entries = await AsyncStorage.multiGet([PROTOCOLS_KEY, INDEX_KEY, CHECKPOINT_META_KEY, PREFS_KEY]);
      const byKey = new Map(entries);
      const rawProtocols = byKey.get(PROTOCOLS_KEY) ?? null;
      let protocols = parse<ProtocolConfig[]>(rawProtocols, []);
      if (rawProtocols === null) {
        protocols = createStarterProtocols();
        await AsyncStorage.setItem(PROTOCOLS_KEY, JSON.stringify(protocols));
      }
      setState({
        hydrated: true,
        protocols,
        sessions: parse<SessionSummary[]>(byKey.get(INDEX_KEY) ?? null, []),
        checkpoint: parse<CheckpointMeta | null>(byKey.get(CHECKPOINT_META_KEY) ?? null, null),
        prefs: { ...DEFAULT_PREFS, ...parse<Partial<Prefs>>(byKey.get(PREFS_KEY) ?? null, {}) },
      });
    } catch {
      setState({ hydrated: true, protocols: createStarterProtocols() });
    }
  })();
  return hydrating;
}

export function setPrefs(patch: Partial<Prefs>): void {
  const prefs = { ...state.prefs, ...patch };
  setState({ prefs });
  void AsyncStorage.setItem(PREFS_KEY, JSON.stringify(prefs)).catch(() => {});
}

function persistProtocols(protocols: ProtocolConfig[]) {
  setState({ protocols });
  void AsyncStorage.setItem(PROTOCOLS_KEY, JSON.stringify(protocols)).catch(() => {});
}

export function upsertProtocol(protocol: ProtocolConfig): void {
  const exists = state.protocols.some((p) => p.id === protocol.id);
  persistProtocols(
    exists ? state.protocols.map((p) => (p.id === protocol.id ? protocol : p)) : [protocol, ...state.protocols],
  );
}

export function deleteProtocol(protocolId: string): void {
  persistProtocols(state.protocols.filter((p) => p.id !== protocolId));
}

export function restoreProtocol(protocol: ProtocolConfig, index: number): void {
  const next = [...state.protocols];
  next.splice(Math.min(index, next.length), 0, protocol);
  persistProtocols(next);
}

export function summarize(session: SessionRecord): SessionSummary {
  const evaluation = session.evaluation;
  const best = evaluation?.epochResults.find((e) => e.epochId === evaluation.candidateEpochId);
  return {
    id: session.id,
    dateTimeIso: session.dateTimeIso,
    protocolId: session.protocolId,
    protocolName: session.protocolSnapshot.name,
    status: session.status,
    deviceName: session.deviceName,
    isSimulated: session.isSimulated,
    epochCount: session.epochs.length,
    rrCount: session.rrIntervals.length,
    candidateBpm: evaluation?.candidateFrequencyBpm ?? null,
    confidence: evaluation?.confidence ?? null,
    amplitudeHr: best ? best.oscillation.medianPeakToTroughHR : null,
    lfPower: best ? best.spectral.lfPowerMs2 : null,
    sdnn: best ? best.timeDomain.sdnn : null,
    rmssd: best ? best.timeDomain.rmssd : null,
    quality: best ? best.quality.qualityScore : null,
  };
}

function persistIndex(sessions: SessionSummary[]) {
  const sorted = [...sessions].sort((a, b) => b.dateTimeIso.localeCompare(a.dateTimeIso));
  setState({ sessions: sorted });
  return AsyncStorage.setItem(INDEX_KEY, JSON.stringify(sorted)).catch(() => {});
}

/** Writes the full measurement first, so the list never names a measurement whose data was not stored. */
export async function saveSession(session: SessionRecord): Promise<void> {
  await writeRecord(session.id, JSON.stringify(session));
  const summary = summarize(session);
  const exists = state.sessions.some((s) => s.id === session.id);
  await persistIndex(exists ? state.sessions.map((s) => (s.id === session.id ? summary : s)) : [summary, ...state.sessions]);
}

export async function loadSession(id: string): Promise<SessionRecord | null> {
  return parse<SessionRecord | null>(await readRecord(id), null);
}

export async function deleteSession(id: string): Promise<void> {
  await persistIndex(state.sessions.filter((s) => s.id !== id));
  await deleteRecord(id);
}

let checkpointWrite: Promise<void> = Promise.resolve();

/** Keeps a running measurement on disk so its raw RR data survives the app being closed. */
export function saveCheckpoint(session: SessionRecord | null): Promise<void> {
  const json = session ? JSON.stringify(session) : null;
  const meta: CheckpointMeta | null = session
    ? { dateTimeIso: session.dateTimeIso, rrCount: session.rrIntervals.length }
    : null;
  setState({ checkpoint: meta });
  // Writes are chained: a later, larger snapshot must never be overwritten by an earlier one finishing late.
  checkpointWrite = checkpointWrite
    .catch(() => {})
    .then(async () => {
      if (json === null) {
        await deleteRecord(CHECKPOINT_FILE);
        await AsyncStorage.removeItem(CHECKPOINT_META_KEY);
      } else {
        await writeRecord(CHECKPOINT_FILE, json);
        await AsyncStorage.setItem(CHECKPOINT_META_KEY, JSON.stringify(meta));
      }
    })
    .catch(() => {});
  return checkpointWrite;
}

export async function loadCheckpoint(): Promise<SessionRecord | null> {
  await checkpointWrite;
  return parse<SessionRecord | null>(await readRecord(CHECKPOINT_FILE), null);
}
