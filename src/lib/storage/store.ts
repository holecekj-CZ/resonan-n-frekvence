import type { ProtocolConfig, SessionRecord } from "@/lib/domain/types";

const PROTOCOLS_KEY = "rezonance_hrv_protocols_v1";
const SESSIONS_KEY = "rezonance_hrv_sessions_v1";
const ACTIVE_SESSION_KEY = "rezonance_hrv_active_session_v1";
const INITIALIZED_KEY = "rezonance_hrv_initialized_v1";

export function createStarterProtocols(): ProtocolConfig[] {
  const now = new Date().toISOString();
  return [
    {
      id: "proto-example-standard",
      name: "Ukázkový protokol (pomalé dýchání)",
      description:
        "Ukázková šablona — libovolně upravte frekvence (včetně hodnot pod 4,5 BPM), délku adaptace i analytické fáze.",
      createdAt: now,
      updatedAt: now,
      defaultInhaleRatio: 40,
      defaultExhaleRatio: 60,
      defaultRecoveryDuration: 60,
      orderMode: "manual",
      epochs: [
        {
          id: "ep-ex-1",
          sequenceNumber: 1,
          breathingRateBpm: 5.5,
          totalDurationSeconds: 180,
          adaptationDurationSeconds: 30,
          inhaleRatio: 40,
          exhaleRatio: 60,
          holdAfterInhaleSeconds: 0,
          holdAfterExhaleSeconds: 0,
          recoveryAfterSeconds: 60,
        },
        {
          id: "ep-ex-2",
          sequenceNumber: 2,
          breathingRateBpm: 5.0,
          totalDurationSeconds: 180,
          adaptationDurationSeconds: 30,
          inhaleRatio: 40,
          exhaleRatio: 60,
          holdAfterInhaleSeconds: 0,
          holdAfterExhaleSeconds: 0,
          recoveryAfterSeconds: 60,
        },
        {
          id: "ep-ex-3",
          sequenceNumber: 3,
          breathingRateBpm: 4.5,
          totalDurationSeconds: 180,
          adaptationDurationSeconds: 30,
          inhaleRatio: 40,
          exhaleRatio: 60,
          holdAfterInhaleSeconds: 0,
          holdAfterExhaleSeconds: 0,
          recoveryAfterSeconds: 60,
        },
        {
          id: "ep-ex-4",
          sequenceNumber: 4,
          breathingRateBpm: 4.0,
          totalDurationSeconds: 180,
          adaptationDurationSeconds: 30,
          inhaleRatio: 40,
          exhaleRatio: 60,
          holdAfterInhaleSeconds: 0,
          holdAfterExhaleSeconds: 0,
          recoveryAfterSeconds: 60,
        },
      ],
    },
  ];
}

export function loadProtocols(): ProtocolConfig[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(PROTOCOLS_KEY);
    if (raw !== null) {
      return JSON.parse(raw) as ProtocolConfig[];
    }
    if (!window.localStorage.getItem(INITIALIZED_KEY)) {
      const starters = createStarterProtocols();
      window.localStorage.setItem(PROTOCOLS_KEY, JSON.stringify(starters));
      window.localStorage.setItem(INITIALIZED_KEY, "1");
      return starters;
    }
    return [];
  } catch {
    return [];
  }
}

export function saveProtocols(protocols: ProtocolConfig[]): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(PROTOCOLS_KEY, JSON.stringify(protocols));
  window.localStorage.setItem(INITIALIZED_KEY, "1");
}

export function upsertProtocol(protocol: ProtocolConfig): ProtocolConfig[] {
  const list = loadProtocols();
  const idx = list.findIndex((p) => p.id === protocol.id);
  const next = idx >= 0 ? list.map((p) => (p.id === protocol.id ? protocol : p)) : [protocol, ...list];
  saveProtocols(next);
  return next;
}

export function deleteProtocol(protocolId: string): ProtocolConfig[] {
  const next = loadProtocols().filter((p) => p.id !== protocolId);
  saveProtocols(next);
  return next;
}

export function loadSessions(): SessionRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(SESSIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SessionRecord[];
    return parsed.sort((a, b) => b.dateTimeIso.localeCompare(a.dateTimeIso));
  } catch {
    return [];
  }
}

export function saveSession(session: SessionRecord): SessionRecord[] {
  if (typeof window === "undefined") return [];
  const existing = loadSessions();
  const idx = existing.findIndex((s) => s.id === session.id);
  const next =
    idx >= 0 ? existing.map((s) => (s.id === session.id ? session : s)) : [session, ...existing];
  window.localStorage.setItem(SESSIONS_KEY, JSON.stringify(next));
  return next;
}

export function getSessionById(id: string): SessionRecord | null {
  return loadSessions().find((s) => s.id === id) ?? null;
}

export function deleteSession(id: string): SessionRecord[] {
  if (typeof window === "undefined") return [];
  const next = loadSessions().filter((s) => s.id !== id);
  window.localStorage.setItem(SESSIONS_KEY, JSON.stringify(next));
  return next;
}

export function saveActiveSessionCheckpoint(session: SessionRecord | null): void {
  if (typeof window === "undefined") return;
  if (session === null) {
    window.localStorage.removeItem(ACTIVE_SESSION_KEY);
  } else {
    window.localStorage.setItem(ACTIVE_SESSION_KEY, JSON.stringify(session));
  }
}

export function loadActiveSessionCheckpoint(): SessionRecord | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(ACTIVE_SESSION_KEY);
    return raw ? (JSON.parse(raw) as SessionRecord) : null;
  } catch {
    return null;
  }
}