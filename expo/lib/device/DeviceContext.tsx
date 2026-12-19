import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import type { ConnectionState, DeviceConnectionEvent, DeviceSource } from "@/lib/domain/types";

import { ble } from "./ble";
import type { BleConnection, FoundDevice } from "./ble.types";
import { parseHeartRateMeasurement, reconstructPacketTimestamps } from "./bleParser";

export interface LiveRRSample {
  sequence: number;
  timestampMs: number;
  rawRR1024: number;
  rrMs: number;
  hrBpm: number;
  packetBatchId: number;
}

type RRSampleListener = (sample: LiveRRSample) => void;
type ConnectionEventListener = (event: DeviceConnectionEvent) => void;

interface DeviceContextValue {
  connectionState: ConnectionState;
  deviceSource: DeviceSource | null;
  deviceId: string | null;
  deviceName: string | null;
  /** Why Bluetooth cannot be used here, or null. */
  unavailableReason: string | null;
  usesSystemPicker: boolean;
  foundDevices: FoundDevice[];
  currentHrBpm: number | null;
  recentRR: LiveRRSample[];
  streamQualityPercent: number;
  lastError: string | null;
  connectionLog: DeviceConnectionEvent[];
  /** Starts looking for sensors: lists them here, or opens the system chooser where there is one. */
  findSensors: () => Promise<void>;
  stopSearch: () => void;
  connectTo: (device: FoundDevice) => Promise<void>;
  disconnect: () => void;
  subscribeRR: (listener: RRSampleListener) => () => void;
  subscribeConnectionEvents: (listener: ConnectionEventListener) => () => void;
}

const DeviceContext = createContext<DeviceContextValue | null>(null);

const RECONNECT_ATTEMPTS = 4;

export function DeviceProvider({ children }: { children: ReactNode }) {
  const [connectionState, setConnectionState] = useState<ConnectionState>("disconnected");
  const [deviceSource, setDeviceSource] = useState<DeviceSource | null>(null);
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [deviceName, setDeviceName] = useState<string | null>(null);
  const [foundDevices, setFoundDevices] = useState<FoundDevice[]>([]);
  const [currentHrBpm, setCurrentHrBpm] = useState<number | null>(null);
  const [recentRR, setRecentRR] = useState<LiveRRSample[]>([]);
  const [lastError, setLastError] = useState<string | null>(null);
  const [connectionLog, setConnectionLog] = useState<DeviceConnectionEvent[]>([]);

  const rrListenersRef = useRef<Set<RRSampleListener>>(new Set());
  const eventListenersRef = useRef<Set<ConnectionEventListener>>(new Set());
  const seqRef = useRef(0);
  const batchRef = useRef(0);
  const eventSeqRef = useRef(0);
  const lastReconstructedTsRef = useRef<number | null>(null);
  const connectionRef = useRef<BleConnection | null>(null);
  const stopScanRef = useRef<(() => void) | null>(null);
  const manualDisconnectRef = useRef(false);
  const attachRef = useRef<(device: FoundDevice) => Promise<void>>(async () => {});

  const pushConnectionEvent = useCallback((eventType: DeviceConnectionEvent["eventType"], description: string) => {
    eventSeqRef.current += 1;
    const ev: DeviceConnectionEvent = {
      id: `ev-${Date.now()}-${eventSeqRef.current}`,
      sessionId: "live",
      timestampMs: performance.now(),
      isoTime: new Date().toISOString(),
      eventType,
      description,
    };
    setConnectionLog((prev) => [ev, ...prev].slice(0, 60));
    eventListenersRef.current.forEach((fn) => fn(ev));
  }, []);

  const handlePacket = useCallback(
    (value: DataView) => {
      try {
        const parsed = parseHeartRateMeasurement(value);
        setCurrentHrBpm(parsed.heartRateBpm);
        if (parsed.rrIntervalsMs.length === 0) return;

        batchRef.current += 1;
        const batchId = batchRef.current;
        const { timestampsMs, hadTimelineGap } = reconstructPacketTimestamps(
          parsed.rrIntervalsMs,
          performance.now(),
          lastReconstructedTsRef.current,
        );
        if (hadTimelineGap) {
          pushConnectionEvent("reconnected", "Časový skok v datech ze senzoru — časová osa RR znovu zarovnána.");
        }

        const samples: LiveRRSample[] = [];
        for (let i = 0; i < parsed.rrIntervalsMs.length; i++) {
          const rrMs = parsed.rrIntervalsMs[i]!;
          const ts = timestampsMs[i]!;
          lastReconstructedTsRef.current = ts;
          seqRef.current += 1;
          samples.push({
            sequence: seqRef.current,
            timestampMs: ts,
            rawRR1024: parsed.rrIntervalsRaw1024[i]!,
            rrMs,
            hrBpm: Math.round(60000 / rrMs),
            packetBatchId: batchId,
          });
        }
        setCurrentHrBpm(samples[samples.length - 1]!.hrBpm);
        setRecentRR((prev) => [...prev, ...samples].slice(-120));
        for (const sample of samples) rrListenersRef.current.forEach((fn) => fn(sample));
      } catch (err) {
        pushConnectionEvent(
          "error",
          `Chyba při čtení dat ze senzoru: ${err instanceof Error ? err.message : "neznámá chyba"}`,
        );
      }
    },
    [pushConnectionEvent],
  );

  const attach = useCallback(
    async (device: FoundDevice) => {
      const connection = await ble.connect(device.id, {
        onPacket: handlePacket,
        onDisconnected: () => {
          connectionRef.current = null;
          if (manualDisconnectRef.current) return;
          setConnectionState("interrupted");
          pushConnectionEvent("disconnected", "Výpadek spojení s HR senzorem. Zahajuji obnovu…");
          void (async () => {
            for (let attempt = 1; attempt <= RECONNECT_ATTEMPTS; attempt++) {
              await new Promise<void>((r) => setTimeout(r, attempt * 1500));
              if (manualDisconnectRef.current) return;
              try {
                pushConnectionEvent("reconnecting", `Pokus o opětovné připojení (${attempt}/${RECONNECT_ATTEMPTS})…`);
                await attachRef.current(device);
                pushConnectionEvent("reconnected", "Spojení s HR senzorem obnoveno.");
                return;
              } catch {
                // next attempt
              }
            }
            setConnectionState("error");
            setLastError("Spojení s HR senzorem se nepodařilo obnovit. Připojte jej znovu.");
            pushConnectionEvent("error", "Automatické obnovení spojení selhalo.");
          })();
        },
      });
      if (manualDisconnectRef.current) {
        connection.disconnect();
        return;
      }
      connectionRef.current = connection;
      setConnectionState("streaming");
      pushConnectionEvent("streaming_started", `Připojeno k ${device.name}, RR stream aktivní.`);
    },
    [handlePacket, pushConnectionEvent],
  );
  attachRef.current = attach;

  const stopSearch = useCallback(() => {
    stopScanRef.current?.();
    stopScanRef.current = null;
    setConnectionState((s) => (s === "scanning" ? "disconnected" : s));
  }, []);

  const connectTo = useCallback(
    async (device: FoundDevice) => {
      stopScanRef.current?.();
      stopScanRef.current = null;
      manualDisconnectRef.current = false;
      setLastError(null);
      setDeviceSource("polar_h10");
      setDeviceId(device.id);
      setDeviceName(device.name);
      setConnectionState("connecting");
      lastReconstructedTsRef.current = null;
      try {
        await attach(device);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Připojení k HR senzoru se nezdařilo.";
        setLastError(`Připojení se nezdařilo: ${msg}`);
        setConnectionState("error");
        pushConnectionEvent("error", msg);
      }
    },
    [attach, pushConnectionEvent],
  );

  const findSensors = useCallback(async () => {
    const reason = ble.unavailableReason();
    if (reason) {
      setLastError(reason);
      setConnectionState("error");
      return;
    }
    setLastError(null);
    manualDisconnectRef.current = false;

    if (ble.usesSystemPicker) {
      try {
        setConnectionState("scanning");
        const device = await ble.pick();
        if (!device) {
          setConnectionState("disconnected");
          return;
        }
        await connectTo(device);
      } catch (err) {
        setLastError(err instanceof Error ? err.message : "Vyhledání senzoru se nezdařilo.");
        setConnectionState("error");
      }
      return;
    }

    const granted = await ble.ensurePermission();
    if (!granted) {
      setLastError("Bez povolení přístupu k Bluetooth nelze senzor najít. Povolte jej v nastavení telefonu.");
      setConnectionState("error");
      return;
    }
    setFoundDevices([]);
    setConnectionState("scanning");
    stopScanRef.current?.();
    stopScanRef.current = ble.scan(
      (device) => setFoundDevices((prev) => (prev.some((d) => d.id === device.id) ? prev : [...prev, device])),
      (message) => {
        stopScanRef.current = null;
        setLastError(message);
        setConnectionState("error");
      },
    );
  }, [connectTo]);

  const disconnect = useCallback(() => {
    manualDisconnectRef.current = true;
    stopScanRef.current?.();
    stopScanRef.current = null;
    connectionRef.current?.disconnect();
    connectionRef.current = null;
    lastReconstructedTsRef.current = null;
    setConnectionState("disconnected");
    setDeviceSource(null);
    setDeviceId(null);
    setDeviceName(null);
    setCurrentHrBpm(null);
    setRecentRR([]);
    pushConnectionEvent("disconnected", "Odpojeno uživatelem.");
  }, [pushConnectionEvent]);

  useEffect(
    () => () => {
      stopScanRef.current?.();
      connectionRef.current?.disconnect();
    },
    [],
  );

  const subscribeRR = useCallback((listener: RRSampleListener) => {
    rrListenersRef.current.add(listener);
    return () => {
      rrListenersRef.current.delete(listener);
    };
  }, []);

  const subscribeConnectionEvents = useCallback((listener: ConnectionEventListener) => {
    eventListenersRef.current.add(listener);
    return () => {
      eventListenersRef.current.delete(listener);
    };
  }, []);

  // Rolling quality over the last 20 intervals: plausible length and no abrupt jump.
  const streamQualityPercent = useMemo(() => {
    const slice = recentRR.slice(-20);
    if (slice.length < 3) return connectionState === "streaming" ? 100 : 0;
    let good = 0;
    for (let i = 0; i < slice.length; i++) {
      const rr = slice[i]!.rrMs;
      const prev = i > 0 ? slice[i - 1]!.rrMs : rr;
      if (rr >= 300 && rr <= 2000 && Math.abs(rr - prev) / Math.max(1, prev) <= 0.25) good += 1;
    }
    return Math.round((good / slice.length) * 100);
  }, [connectionState, recentRR]);

  const value = useMemo<DeviceContextValue>(
    () => ({
      connectionState,
      deviceSource,
      deviceId,
      deviceName,
      unavailableReason: ble.unavailableReason(),
      usesSystemPicker: ble.usesSystemPicker,
      foundDevices,
      currentHrBpm,
      recentRR,
      streamQualityPercent,
      lastError,
      connectionLog,
      findSensors,
      stopSearch,
      connectTo,
      disconnect,
      subscribeRR,
      subscribeConnectionEvents,
    }),
    [
      connectionLog,
      connectionState,
      connectTo,
      currentHrBpm,
      deviceId,
      deviceName,
      deviceSource,
      disconnect,
      findSensors,
      foundDevices,
      lastError,
      recentRR,
      stopSearch,
      streamQualityPercent,
      subscribeConnectionEvents,
      subscribeRR,
    ],
  );

  return <DeviceContext.Provider value={value}>{children}</DeviceContext.Provider>;
}

export function useDevice(): DeviceContextValue {
  const ctx = useContext(DeviceContext);
  if (!ctx) throw new Error("useDevice musí být použit uvnitř DeviceProvider.");
  return ctx;
}

export function formatConnectionStateCs(state: ConnectionState): string {
  switch (state) {
    case "disconnected":
      return "Nepřipojeno";
    case "scanning":
      return "Vyhledávání";
    case "connecting":
      return "Připojování";
    case "connected":
      return "Připojeno";
    case "streaming":
      return "Signál přichází";
    case "interrupted":
      return "Přerušeno";
    case "error":
      return "Chyba";
  }
}
