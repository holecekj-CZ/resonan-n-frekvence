import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type {
  ConnectionState,
  DeviceConnectionEvent,
  DeviceSource,
  SimulatorSettings,
} from "@/lib/domain/types";
import {
  HEART_RATE_MEASUREMENT_CHAR_UUID,
  HEART_RATE_SERVICE_UUID,
  parseHeartRateMeasurement,
  reconstructPacketTimestamps,
} from "./bleParser";
import { DEFAULT_SIMULATOR_SETTINGS, generateSimulatedBeat } from "./simulator";

export interface LiveRRSample {
  sequence: number;
  timestampMs: number;
  rawRR1024: number;
  rrMs: number;
  hrBpm: number;
  packetBatchId: number;
  isSimulated: boolean;
}

type RRSampleListener = (sample: LiveRRSample) => void;
type ConnectionEventListener = (event: DeviceConnectionEvent) => void;

interface BluetoothRemoteGATTCharacteristicLike extends EventTarget {
  startNotifications(): Promise<BluetoothRemoteGATTCharacteristicLike>;
  stopNotifications(): Promise<BluetoothRemoteGATTCharacteristicLike>;
  value?: DataView;
}

interface BluetoothRemoteGATTServiceLike {
  getCharacteristic(uuid: number): Promise<BluetoothRemoteGATTCharacteristicLike>;
}

interface BluetoothRemoteGATTServerLike {
  connected: boolean;
  connect(): Promise<BluetoothRemoteGATTServerLike>;
  disconnect(): void;
  getPrimaryService(uuid: number): Promise<BluetoothRemoteGATTServiceLike>;
}

interface BluetoothDeviceLike extends EventTarget {
  id: string;
  name?: string;
  gatt?: BluetoothRemoteGATTServerLike;
}

interface DeviceContextValue {
  connectionState: ConnectionState;
  deviceSource: DeviceSource | null;
  deviceId: string | null;
  deviceName: string | null;
  isSimulated: boolean;
  webBluetoothSupported: boolean;
  currentHrBpm: number | null;
  recentRR: LiveRRSample[];
  streamQualityPercent: number;
  lastError: string | null;
  connectionLog: DeviceConnectionEvent[];
  simulatorSettings: SimulatorSettings;
  updateSimulatorSettings: (patch: Partial<SimulatorSettings>) => void;
  connectPolarH10: () => Promise<void>;
  startSimulator: () => void;
  disconnect: () => void;
  subscribeRR: (listener: RRSampleListener) => () => void;
  subscribeConnectionEvents: (listener: ConnectionEventListener) => () => void;
}

const DeviceContext = createContext<DeviceContextValue | null>(null);

export function DeviceProvider({ children }: { children: ReactNode }) {
  const [connectionState, setConnectionState] = useState<ConnectionState>("disconnected");
  const [deviceSource, setDeviceSource] = useState<DeviceSource | null>(null);
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [deviceName, setDeviceName] = useState<string | null>(null);
  const [currentHrBpm, setCurrentHrBpm] = useState<number | null>(null);
  const [recentRR, setRecentRR] = useState<LiveRRSample[]>([]);
  const [lastError, setLastError] = useState<string | null>(null);
  const [connectionLog, setConnectionLog] = useState<DeviceConnectionEvent[]>([]);
  const [simulatorSettings, setSimulatorSettings] = useState<SimulatorSettings>(
    DEFAULT_SIMULATOR_SETTINGS,
  );
  const [webBluetoothSupported, setWebBluetoothSupported] = useState(false);

  const rrListenersRef = useRef<Set<RRSampleListener>>(new Set());
  const eventListenersRef = useRef<Set<ConnectionEventListener>>(new Set());
  const simSettingsRef = useRef<SimulatorSettings>(simulatorSettings);
  simSettingsRef.current = simulatorSettings;

  const simTimerRef = useRef<number | null>(null);
  const simElapsedMsRef = useRef<number>(0);
  const seqRef = useRef<number>(0);
  const batchRef = useRef<number>(0);
  const lastReconstructedTsRef = useRef<number | null>(null);
  const bleDeviceRef = useRef<BluetoothDeviceLike | null>(null);
  const bleCharRef = useRef<BluetoothRemoteGATTCharacteristicLike | null>(null);
  const manualDisconnectRef = useRef<boolean>(false);

  useEffect(() => {
    setWebBluetoothSupported(
      typeof navigator !== "undefined" &&
        "bluetooth" in navigator &&
        typeof (navigator as unknown as { bluetooth?: { requestDevice?: unknown } }).bluetooth
          ?.requestDevice === "function",
    );
  }, []);

  const pushConnectionEvent = useCallback(
    (eventType: DeviceConnectionEvent["eventType"], description: string) => {
      const ev: DeviceConnectionEvent = {
        id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        sessionId: "live",
        timestampMs: performance.now(),
        isoTime: new Date().toISOString(),
        eventType,
        description,
      };
      setConnectionLog((prev) => [ev, ...prev].slice(0, 60));
      eventListenersRef.current.forEach((fn) => fn(ev));
    },
    [],
  );

  const emitSample = useCallback((sample: LiveRRSample) => {
    setCurrentHrBpm(sample.hrBpm);
    setRecentRR((prev) => [...prev.slice(-119), sample]);
    rrListenersRef.current.forEach((fn) => fn(sample));
  }, []);

  const stopSimulatorInternal = useCallback(() => {
    if (simTimerRef.current !== null) {
      window.clearTimeout(simTimerRef.current);
      simTimerRef.current = null;
    }
  }, []);

  const disconnect = useCallback(() => {
    manualDisconnectRef.current = true;
    stopSimulatorInternal();

    if (bleCharRef.current) {
      try {
        void bleCharRef.current.stopNotifications();
      } catch {
        // ignore cleanup errors
      }
      bleCharRef.current = null;
    }

    if (bleDeviceRef.current?.gatt?.connected) {
      bleDeviceRef.current.gatt.disconnect();
    }
    bleDeviceRef.current = null;
    lastReconstructedTsRef.current = null;

    setConnectionState("disconnected");
    setDeviceSource(null);
    setDeviceId(null);
    setDeviceName(null);
    setCurrentHrBpm(null);
    pushConnectionEvent("disconnected", "Odpojeno uživatelem.");
  }, [pushConnectionEvent, stopSimulatorInternal]);

  const attachBleNotifications = useCallback(
    async (device: BluetoothDeviceLike) => {
      if (!device.gatt) throw new Error("Zařízení nepodporuje GATT.");
      const server = await device.gatt.connect();
      setConnectionState("connected");
      pushConnectionEvent("connected", `Připojeno k ${device.name ?? "Polar H10"}.`);

      const service = await server.getPrimaryService(HEART_RATE_SERVICE_UUID);
      const characteristic = await service.getCharacteristic(HEART_RATE_MEASUREMENT_CHAR_UUID);
      bleCharRef.current = characteristic;

      const onNotification = (event: Event) => {
        const target = event.target as BluetoothRemoteGATTCharacteristicLike | null;
        if (!target?.value) return;
        try {
          const parsed = parseHeartRateMeasurement(target.value);
          setCurrentHrBpm(parsed.heartRateBpm);
          if (parsed.rrIntervalsMs.length === 0) return;

          batchRef.current += 1;
          const batchId = batchRef.current;
          const arrivalMs = performance.now();
          const { timestampsMs, hadTimelineGap } = reconstructPacketTimestamps(
            parsed.rrIntervalsMs,
            arrivalMs,
            lastReconstructedTsRef.current,
          );

          if (hadTimelineGap) {
            pushConnectionEvent(
              "reconnected",
              "Detekován časový skok v BLE streamu — časová osa RR znovu zarovnána.",
            );
          }

          for (let i = 0; i < parsed.rrIntervalsMs.length; i++) {
            const rrMs = parsed.rrIntervalsMs[i]!;
            const rawRR1024 = parsed.rrIntervalsRaw1024[i]!;
            const ts = timestampsMs[i]!;
            lastReconstructedTsRef.current = ts;
            seqRef.current += 1;
            emitSample({
              sequence: seqRef.current,
              timestampMs: ts,
              rawRR1024,
              rrMs,
              hrBpm: Math.round(60000 / rrMs),
              packetBatchId: batchId,
              isSimulated: false,
            });
          }
        } catch (err) {
          pushConnectionEvent(
            "error",
            `Chyba při čtení BLE paketu: ${err instanceof Error ? err.message : "neznámá chyba"}`,
          );
        }
      };

      characteristic.addEventListener("characteristicvaluechanged", onNotification);
      await characteristic.startNotifications();
      setConnectionState("streaming");
      pushConnectionEvent("streaming_started", "RR stream aktivní (Heart Rate Service 0x180D).");
    },
    [emitSample, pushConnectionEvent],
  );

  const connectPolarH10 = useCallback(async () => {
    stopSimulatorInternal();
    manualDisconnectRef.current = false;
    setLastError(null);

    const navBt = (
      navigator as unknown as {
        bluetooth?: {
          requestDevice: (opts: unknown) => Promise<BluetoothDeviceLike>;
        };
      }
    ).bluetooth;

    if (!navBt) {
      const msg =
        "Tento prohlížeč nepodporuje Web Bluetooth API. Na Androidu použijte Chrome/Edge, nebo aktivujte Simulátor RR streamu.";
      setLastError(msg);
      setConnectionState("error");
      pushConnectionEvent("error", msg);
      return;
    }

    try {
      setConnectionState("scanning");
      const device = await navBt.requestDevice({
        filters: [{ services: [HEART_RATE_SERVICE_UUID] }, { namePrefix: "Polar" }],
        optionalServices: [HEART_RATE_SERVICE_UUID],
      });

      bleDeviceRef.current = device;
      setDeviceSource("polar_h10");
      setDeviceId(device.id);
      setDeviceName(device.name ?? "Polar H10");
      setConnectionState("connecting");
      lastReconstructedTsRef.current = null;

      device.addEventListener("gattserverdisconnected", () => {
        if (manualDisconnectRef.current) return;
        setConnectionState("interrupted");
        pushConnectionEvent("disconnected", "Výpadek BLE spojení s Polar H10. Zahajuji obnovu...");

        // Automatic reconnect loop (up to 4 attempts)
        void (async () => {
          for (let attempt = 1; attempt <= 4; attempt++) {
            if (manualDisconnectRef.current) return;
            await new Promise((r) => setTimeout(r, attempt * 1500));
            try {
              pushConnectionEvent("reconnecting", `Pokus o opětovné připojení (${attempt}/4)...`);
              await attachBleNotifications(device);
              pushConnectionEvent("reconnected", "Spojení s Polar H10 úspěšně obnoveno.");
              return;
            } catch {
              // continue retrying
            }
          }
          setConnectionState("error");
          setLastError("Nepodařilo se automaticky obnovit spojení s Polar H10.");
          pushConnectionEvent("error", "Automatické obnovení spojení selhalo.");
        })();
      });

      await attachBleNotifications(device);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Připojení k Polar H10 se nezdařilo.";
      if (msg.toLowerCase().includes("cancel")) {
        setConnectionState("disconnected");
        return;
      }
      setLastError(msg);
      setConnectionState("error");
      pushConnectionEvent("error", msg);
    }
  }, [attachBleNotifications, pushConnectionEvent, stopSimulatorInternal]);

  const startSimulator = useCallback(() => {
    disconnect();
    manualDisconnectRef.current = false;
    setLastError(null);
    setDeviceSource("simulator");
    setDeviceId("sim-polar-h10");
    setDeviceName("Simulátor Polar H10 (SIMULOVANÁ DATA)");
    setConnectionState("streaming");
    simElapsedMsRef.current = performance.now();
    lastReconstructedTsRef.current = simElapsedMsRef.current;
    pushConnectionEvent("streaming_started", "Spuštěn simulátor RR streamu (simulovaná data).");

    const scheduleNextBeat = () => {
      const settings = simSettingsRef.current;
      // Optional simulated BLE dropout
      if (settings.dropoutProbability > 0 && Math.random() < settings.dropoutProbability) {
        pushConnectionEvent("disconnected", "Simulovaný výpadek BLE paketu (3 s).");
        simElapsedMsRef.current += 3000;
        simTimerRef.current = window.setTimeout(() => {
          pushConnectionEvent("reconnected", "Simulovaný stream obnoven po výpadku.");
          scheduleNextBeat();
        }, 3000);
        return;
      }

      const beat = generateSimulatedBeat(simElapsedMsRef.current, settings);
      simElapsedMsRef.current = beat.timestampMs;
      seqRef.current += 1;
      batchRef.current += 1;

      emitSample({
        sequence: seqRef.current,
        timestampMs: beat.timestampMs,
        rawRR1024: beat.rawRR1024,
        rrMs: beat.rrMs,
        hrBpm: beat.hrBpm,
        packetBatchId: batchRef.current,
        isSimulated: true,
      });

      simTimerRef.current = window.setTimeout(scheduleNextBeat, Math.max(250, beat.rrMs));
    };

    scheduleNextBeat();
  }, [disconnect, emitSample, pushConnectionEvent]);

  useEffect(() => {
    return () => {
      stopSimulatorInternal();
    };
  }, [stopSimulatorInternal]);

  const updateSimulatorSettings = useCallback((patch: Partial<SimulatorSettings>) => {
    setSimulatorSettings((prev) => ({ ...prev, ...patch }));
  }, []);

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

  // Compute live rolling RR stream quality over last 20 intervals
  const streamQualityPercent = useMemo(() => {
    const slice = recentRR.slice(-20);
    if (slice.length < 3) return connectionState === "streaming" ? 100 : 0;
    let good = 0;
    for (let i = 0; i < slice.length; i++) {
      const rr = slice[i]!.rrMs;
      const prev = i > 0 ? slice[i - 1]!.rrMs : rr;
      const jump = Math.abs(rr - prev) / Math.max(1, prev);
      if (rr >= 300 && rr <= 2000 && jump <= 0.25) {
        good += 1;
      }
    }
    return Math.round((good / slice.length) * 100);
  }, [connectionState, recentRR]);

  const value = useMemo<DeviceContextValue>(
    () => ({
      connectionState,
      deviceSource,
      deviceId,
      deviceName,
      isSimulated: deviceSource === "simulator",
      webBluetoothSupported,
      currentHrBpm,
      recentRR,
      streamQualityPercent,
      lastError,
      connectionLog,
      simulatorSettings,
      updateSimulatorSettings,
      connectPolarH10,
      startSimulator,
      disconnect,
      subscribeRR,
      subscribeConnectionEvents,
    }),
    [
      connectionLog,
      connectionState,
      connectPolarH10,
      currentHrBpm,
      deviceId,
      deviceName,
      deviceSource,
      disconnect,
      lastError,
      recentRR,
      simulatorSettings,
      startSimulator,
      streamQualityPercent,
      subscribeConnectionEvents,
      subscribeRR,
      updateSimulatorSettings,
      webBluetoothSupported,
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
      return "Streamování";
    case "interrupted":
      return "Přerušeno";
    case "error":
      return "Chyba";
  }
}