import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { BackHandler, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { BreathingPacer } from "@/components/app/BreathingPacer";
import { Note, Reading } from "@/components/app/Rows";
import { Strip } from "@/components/app/Strip";
import { SegmentedControl } from "@/components/native";
import { Button } from "@/components/ui/Button";
import { Text } from "@/components/ui/Text";
import { useToast } from "@/components/ui/Toast";
import { evaluateSessionResonance } from "@/lib/analysis/resonance";
import { playPhaseCue, primeVoice, type CuePreferences } from "@/lib/device/cues";
import { formatConnectionStateCs, useDevice, type LiveRRSample } from "@/lib/device/DeviceContext";
import { keepScreenOn } from "@/lib/device/keepAwake";
import { computeCyclePlan, evaluatePacerAtMs, formatDurationCs, formatPhaseLabelCs } from "@/lib/domain/pacer";
import {
  DEFAULT_ANALYSIS_CONFIG,
  SOFTWARE_VERSION,
  type BreathingPhase,
  type DeviceConnectionEvent,
  type EpochPhaseType,
  type EpochRecord,
  type ProtocolConfig,
  type RRIntervalRecord,
  type SessionRecord,
} from "@/lib/domain/types";
import { cz } from "@/lib/format";
import { readable } from "@/lib/layout";
import { getStore, saveCheckpoint, saveSession, setPrefs, useStore, type PacerType } from "@/lib/storage/store";
import { space } from "@/lib/theme";

interface RunDisplay {
  epochIndex: number;
  inRest: boolean;
  epochPhaseType: EpochPhaseType;
  breathingPhase: BreathingPhase;
  phaseRemainingSec: number;
  circleLevel: number;
  phaseProgress: number;
  epochRemainingSec: number;
  totalRemainingSec: number;
  recordedRRCount: number;
}

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

function resolveProtocol(protocolId: string | undefined, repeatBpm: number | null): ProtocolConfig | null {
  const found = getStore().protocols.find((p) => p.id === protocolId) ?? null;
  if (!found) return null;
  if (repeatBpm !== null) {
    const filtered = found.epochs.filter((e) => Math.abs(e.breathingRateBpm - repeatBpm) < 0.01);
    if (filtered.length > 0) {
      return { ...found, name: `${found.name} (opakování ${cz(repeatBpm, 2)} dechů/min)`, epochs: filtered };
    }
  }
  return found;
}

export default function RunScreen() {
  const params = useLocalSearchParams<{ protocolId?: string; repeatBpm?: string }>();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { prefs } = useStore();
  const { connectionState, deviceId, deviceName, deviceSource, currentHrBpm, streamQualityPercent, recentRR, subscribeRR, subscribeConnectionEvents } =
    useDevice();

  const [mode, setMode] = useState<"starting" | "running" | "paused" | "finishing" | "failed">("starting");
  const [display, setDisplay] = useState<RunDisplay>({
    epochIndex: 0,
    inRest: false,
    epochPhaseType: "adaptation",
    breathingPhase: "inhale",
    phaseRemainingSec: 0,
    circleLevel: 0,
    phaseProgress: 0,
    epochRemainingSec: 0,
    totalRemainingSec: 0,
    recordedRRCount: 0,
  });

  // Timing and recording live in refs: they must not depend on React renders.
  const sessionRef = useRef<SessionRecord | null>(null);
  const rrSeqRef = useRef(0);
  const eventSeqRef = useRef(0);
  const epochIdxRef = useRef(0);
  const inRestRef = useRef(false);
  const stageStartRef = useRef(0);
  const pausedElapsedRef = useRef(0);
  const sessionStartRef = useRef(0);
  const lastPhaseRef = useRef<BreathingPhase | null>(null);
  const lastPhaseStartRef = useRef(0);
  const pausedRef = useRef(false);
  const runningRef = useRef(false);
  const finishingRef = useRef(false);
  const cuesRef = useRef<CuePreferences>(prefs);
  cuesRef.current = prefs;
  const deviceRef = useRef({ deviceId, deviceName, deviceSource });
  deviceRef.current = { deviceId, deviceName, deviceSource };

  const logEvent = useCallback((eventType: DeviceConnectionEvent["eventType"], description: string) => {
    const sess = sessionRef.current;
    if (!sess) return;
    eventSeqRef.current += 1;
    sess.connectionEvents.push({
      id: `sev-${sess.id}-${eventSeqRef.current}`,
      sessionId: sess.id,
      timestampMs: Math.max(0, performance.now() - sessionStartRef.current),
      isoTime: new Date().toISOString(),
      eventType,
      description,
    });
  }, []);

  const finalize = useCallback(
    (finalStatus: "completed" | "interrupted") => {
      if (finishingRef.current) return;
      finishingRef.current = true;
      runningRef.current = false;
      pausedRef.current = false;
      const sess = sessionRef.current;
      if (!sess) {
        router.back();
        return;
      }
      const nowRelMs = Math.max(0, performance.now() - sessionStartRef.current);
      sess.durationSeconds = Math.round(nowRelMs / 1000);
      sess.status = finalStatus;
      const curEp = sess.epochs[epochIdxRef.current];
      if (curEp && curEp.endTimestampMs === null) {
        curEp.endTimestampMs = nowRelMs;
        curEp.status = finalStatus === "completed" ? "completed" : "interrupted";
      }
      setMode("finishing");
      // Let the "evaluating" state paint before the analysis blocks the thread for a moment.
      setTimeout(() => {
        void (async () => {
          try {
            const { updatedRR, artifactEvents, evaluation } = evaluateSessionResonance(sess);
            const finished: SessionRecord = { ...sess, rrIntervals: updatedRR, artifactEvents, evaluation };
            await saveSession(finished);
            await saveCheckpoint(null);
            sessionRef.current = null;
            keepScreenOn(false);
            router.replace({ pathname: "/results/[id]", params: { id: finished.id } });
          } catch {
            // The raw data is still in the checkpoint; the Měření and Historie screens offer to save it.
            await saveCheckpoint(sess);
            keepScreenOn(false);
            setMode("failed");
          }
        })();
      }, 30);
    },
    [],
  );

  // Start once, on entering the screen: the tap on "Zahájit měření" was the start.
  useEffect(() => {
    const repeatBpm = params.repeatBpm ? Number(params.repeatBpm) : Number.NaN;
    const protocol = resolveProtocol(params.protocolId, Number.isFinite(repeatBpm) ? repeatBpm : null);
    if (!protocol || protocol.epochs.length === 0) {
      setMode("failed");
      return;
    }
    const sessionId = `sess-${Date.now()}`;
    const snapshot = clone(protocol);
    const epochs: EpochRecord[] = snapshot.epochs.map((ep, i) => {
      const plan = computeCyclePlan(ep.breathingRateBpm, ep.inhaleRatio, ep.exhaleRatio, ep.holdAfterInhaleSeconds, ep.holdAfterExhaleSeconds);
      return {
        id: `${sessionId}-ep-${i + 1}`,
        sessionId,
        sequenceNumber: i + 1,
        breathingRateBpm: ep.breathingRateBpm,
        totalDurationSeconds: ep.totalDurationSeconds,
        adaptationDurationSeconds: ep.adaptationDurationSeconds,
        analysisDurationSeconds: Math.max(0, ep.totalDurationSeconds - ep.adaptationDurationSeconds),
        inhaleDurationSeconds: plan.inhaleDurationSeconds,
        exhaleDurationSeconds: plan.exhaleDurationSeconds,
        holdAfterInhaleSeconds: ep.holdAfterInhaleSeconds,
        holdAfterExhaleSeconds: ep.holdAfterExhaleSeconds,
        startTimestampMs: 0,
        endTimestampMs: null,
        status: "pending",
        qualityScore: 0,
      };
    });
    const device = deviceRef.current;
    sessionRef.current = {
      id: sessionId,
      dateTimeIso: new Date().toISOString(),
      durationSeconds: 0,
      status: "in_progress",
      protocolId: snapshot.id,
      protocolSnapshot: snapshot,
      deviceId: device.deviceId ?? "unknown",
      deviceName: device.deviceName ?? "HR senzor",
      deviceSource: device.deviceSource ?? "polar_h10",
      isSimulated: false,
      notes: "",
      softwareVersion: SOFTWARE_VERSION,
      epochs,
      rrIntervals: [],
      artifactEvents: [],
      connectionEvents: [],
      phaseEvents: [],
      analysisConfig: clone(DEFAULT_ANALYSIS_CONFIG),
      evaluation: null,
    };
    const now = performance.now();
    sessionStartRef.current = now;
    stageStartRef.current = now;
    runningRef.current = true;
    if (cuesRef.current.voiceEnabled) void primeVoice("Začínáme");
    logEvent("streaming_started", `Test zahájen (${snapshot.name}).`);
    void saveCheckpoint(sessionRef.current);
    keepScreenOn(true);
    setMode("running");
    return () => {
      runningRef.current = false;
      keepScreenOn(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Android's back button must not drop a running test.
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (mode === "failed") return false;
      toast.show({ message: "Měření ukončíte tlačítkem Ukončit a uložit" });
      return true;
    });
    return () => sub.remove();
  }, [mode, toast]);

  useEffect(() => {
    const unsubRR = subscribeRR((sample: LiveRRSample) => {
      const sess = sessionRef.current;
      if (!runningRef.current || !sess) return;
      let epochId = "rest";
      let phaseType: EpochPhaseType = "rest";
      if (!inRestRef.current) {
        const curEp = sess.epochs[epochIdxRef.current];
        if (curEp) {
          epochId = curEp.id;
          const elapsedSec = (pausedRef.current ? pausedElapsedRef.current : performance.now() - stageStartRef.current) / 1000;
          phaseType = elapsedSec < curEp.adaptationDurationSeconds ? "adaptation" : "analysis";
        }
      }
      rrSeqRef.current += 1;
      const rec: RRIntervalRecord = {
        id: `rr-${sess.id}-${rrSeqRef.current}`,
        sessionId: sess.id,
        epochId,
        phaseType,
        sequenceNumber: rrSeqRef.current,
        timestampMs: Math.max(0, sample.timestampMs - sessionStartRef.current),
        rawRR1024: sample.rawRR1024,
        rrMilliseconds: sample.rrMs,
        cleanedRR: sample.rrMs,
        packetBatchId: sample.packetBatchId,
        artifactFlag: false,
        artifactType: null,
        correctionType: "none",
        correctionReason: null,
        manualOverride: null,
      };
      sess.rrIntervals.push(rec);
      // Every 15 beats the test is written to disk, so its data survives the app being closed.
      if (rrSeqRef.current % 15 === 0) void saveCheckpoint(sess);
    });
    const unsubConn = subscribeConnectionEvents((ev) => {
      const sess = sessionRef.current;
      if (!runningRef.current || !sess) return;
      sess.connectionEvents.push({
        ...ev,
        sessionId: sess.id,
        timestampMs: Math.max(0, performance.now() - sessionStartRef.current),
      });
    });
    return () => {
      unsubRR();
      unsubConn();
    };
  }, [subscribeConnectionEvents, subscribeRR]);

  // The pacer loop reads the monotonic clock, so a late tick never shifts the breathing phases.
  useEffect(() => {
    if (mode !== "running") return;
    const tick = () => {
      const sess = sessionRef.current;
      if (!runningRef.current || pausedRef.current || !sess) return;
      const snapshot = sess.protocolSnapshot;
      const idx = epochIdxRef.current;
      const epConfig = snapshot.epochs[idx];
      const epRec = sess.epochs[idx];
      if (!epConfig || !epRec) {
        finalize("completed");
        return;
      }
      const now = performance.now();
      const stageElapsedMs = now - stageStartRef.current;
      const stageElapsedSec = stageElapsedMs / 1000;

      let futureSec = 0;
      for (let i = idx + 1; i < snapshot.epochs.length; i++) {
        const next = snapshot.epochs[i]!;
        futureSec += next.totalDurationSeconds;
        if (i < snapshot.epochs.length - 1) futureSec += next.recoveryAfterSeconds;
      }

      if (inRestRef.current) {
        const restRem = Math.max(0, epConfig.recoveryAfterSeconds - stageElapsedSec);
        if (restRem <= 0) {
          inRestRef.current = false;
          epochIdxRef.current = idx + 1;
          const nextRec = sess.epochs[idx + 1];
          if (!nextRec) {
            finalize("completed");
            return;
          }
          nextRec.startTimestampMs = now - sessionStartRef.current;
          stageStartRef.current = now;
          lastPhaseRef.current = null;
          void saveCheckpoint(sess);
          return;
        }
        setDisplay({
          epochIndex: idx,
          inRest: true,
          epochPhaseType: "rest",
          breathingPhase: "rest",
          phaseRemainingSec: restRem,
          circleLevel: 0.35,
          phaseProgress: 0,
          epochRemainingSec: restRem,
          totalRemainingSec: restRem + futureSec,
          recordedRRCount: sess.rrIntervals.length,
        });
        return;
      }

      const epochRem = Math.max(0, epConfig.totalDurationSeconds - stageElapsedSec);
      if (epochRem <= 0) {
        epRec.endTimestampMs = now - sessionStartRef.current;
        epRec.status = "completed";
        void saveCheckpoint(sess);
        if (idx + 1 >= snapshot.epochs.length) {
          finalize("completed");
          return;
        }
        if (epConfig.recoveryAfterSeconds > 0) {
          inRestRef.current = true;
          stageStartRef.current = now;
          lastPhaseRef.current = "rest";
          playPhaseCue("rest", cuesRef.current);
        } else {
          epochIdxRef.current = idx + 1;
          sess.epochs[idx + 1]!.startTimestampMs = now - sessionStartRef.current;
          stageStartRef.current = now;
          lastPhaseRef.current = null;
        }
        return;
      }

      const plan = computeCyclePlan(
        epConfig.breathingRateBpm,
        epConfig.inhaleRatio,
        epConfig.exhaleRatio,
        epConfig.holdAfterInhaleSeconds,
        epConfig.holdAfterExhaleSeconds,
      );
      const pacer = evaluatePacerAtMs(stageElapsedMs, plan);
      if (lastPhaseRef.current !== pacer.phase) {
        const relNow = now - sessionStartRef.current;
        if (lastPhaseRef.current !== null) {
          eventSeqRef.current += 1;
          sess.phaseEvents.push({
            id: `pe-${sess.id}-${eventSeqRef.current}`,
            epochId: epRec.id,
            timestampMs: relNow,
            phase: lastPhaseRef.current,
            plannedDurationSeconds: pacer.phaseDurationSeconds,
            actualDurationSeconds: Math.max(0, (relNow - lastPhaseStartRef.current) / 1000),
          });
        }
        lastPhaseRef.current = pacer.phase;
        lastPhaseStartRef.current = relNow;
        playPhaseCue(pacer.phase, cuesRef.current);
      }

      setDisplay({
        epochIndex: idx,
        inRest: false,
        epochPhaseType: stageElapsedSec < epConfig.adaptationDurationSeconds ? "adaptation" : "analysis",
        breathingPhase: pacer.phase,
        phaseRemainingSec: pacer.phaseRemainingSeconds,
        circleLevel: pacer.circleLevel,
        phaseProgress: pacer.phaseProgress,
        epochRemainingSec: epochRem,
        totalRemainingSec: epochRem + (idx < snapshot.epochs.length - 1 ? epConfig.recoveryAfterSeconds : 0) + futureSec,
        recordedRRCount: sess.rrIntervals.length,
      });
    };
    const timer = setInterval(tick, 33);
    return () => clearInterval(timer);
  }, [finalize, mode]);

  const pause = () => {
    pausedElapsedRef.current = performance.now() - stageStartRef.current;
    pausedRef.current = true;
    logEvent("paused", "Test pozastaven uživatelem.");
    setMode("paused");
  };

  const resume = () => {
    stageStartRef.current = performance.now() - pausedElapsedRef.current;
    pausedRef.current = false;
    logEvent("resumed", "Test obnoven uživatelem.");
    setMode("running");
  };

  /** A stage restarted or entered while paused begins at zero and stays paused. */
  const restartStageClock = () => {
    stageStartRef.current = performance.now();
    pausedElapsedRef.current = 0;
    lastPhaseRef.current = null;
  };

  const skipEpoch = () => {
    const sess = sessionRef.current;
    if (!sess) return;
    const idx = epochIdxRef.current;
    const curEp = sess.epochs[idx];
    if (curEp && !inRestRef.current) {
      curEp.endTimestampMs = performance.now() - sessionStartRef.current;
      curEp.status = "skipped";
    }
    logEvent("epoch_skipped", `Epocha #${idx + 1} přeskočena uživatelem.`);
    if (idx + 1 >= sess.epochs.length) {
      finalize("completed");
      return;
    }
    inRestRef.current = false;
    epochIdxRef.current = idx + 1;
    const nextEp = sess.epochs[idx + 1]!;
    nextEp.startTimestampMs = performance.now() - sessionStartRef.current;
    restartStageClock();
    toast.show({ message: `Tempo ${cz(nextEp.breathingRateBpm, 2)} dechů/min` });
  };

  const repeatEpoch = () => {
    const sess = sessionRef.current;
    if (!sess) return;
    const idx = epochIdxRef.current;
    const curEp = sess.epochs[idx];
    if (!curEp) return;
    inRestRef.current = false;
    curEp.startTimestampMs = performance.now() - sessionStartRef.current;
    curEp.endTimestampMs = null;
    curEp.status = "pending";
    restartStageClock();
    logEvent("epoch_repeated", `Epocha #${idx + 1} spuštěna znovu.`);
    toast.show({ message: `Tempo ${cz(curEp.breathingRateBpm, 2)} dechů/min od začátku` });
  };

  if (mode === "failed") {
    return (
      <View className="flex-1 items-center justify-center gap-inset bg-background px-margin">
        <Text className="text-center text-[22px] font-bold leading-[28px] text-foreground">Měření se nepodařilo dokončit</Text>
        <Note>Pokud už běželo, jeho data čekají na uložení na kartě Měření.</Note>
        <Button onPress={() => router.back()}>Zpět</Button>
      </View>
    );
  }

  if (mode === "finishing" || mode === "starting") {
    return (
      <View className="flex-1 items-center justify-center gap-stack bg-background px-margin">
        <Text className="text-center text-[22px] font-bold leading-[28px] text-foreground">
          {mode === "finishing" ? "Vyhodnocuji měření…" : "Připravuji měření…"}
        </Text>
        {mode === "finishing" ? <Note>Ukládám naměřená data a počítám výsledek.</Note> : null}
      </View>
    );
  }

  const session = sessionRef.current;
  const epochConfig = session?.protocolSnapshot.epochs[display.epochIndex];
  const plan = computeCyclePlan(
    epochConfig?.breathingRateBpm ?? 5,
    epochConfig?.inhaleRatio ?? 40,
    epochConfig?.exhaleRatio ?? 60,
    epochConfig?.holdAfterInhaleSeconds ?? 0,
    epochConfig?.holdAfterExhaleSeconds ?? 0,
  );
  const stageLabel =
    display.epochPhaseType === "adaptation" ? "adaptace" : display.epochPhaseType === "analysis" ? "analýza" : "přestávka";
  const paused = mode === "paused";

  return (
    <View className="flex-1 bg-background">
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + space.inset, paddingBottom: space.inset }}>
        <View style={readable} className="px-margin">
          <View className="flex-row items-baseline justify-between gap-item">
            <Text className="flex-1 text-[15px] leading-[20px] text-muted-foreground">
              Tempo {display.epochIndex + 1} z {session?.epochs.length ?? 0} · {stageLabel}
            </Text>
            <Text className="text-[15px] leading-[20px] text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
              zbývá {formatDurationCs(display.totalRemainingSec)}
            </Text>
          </View>

          <Text accessibilityRole="header" accessibilityLiveRegion="polite" className="mt-inset text-center text-[34px] font-bold leading-[41px] text-foreground">
            {paused ? "Pozastaveno" : formatPhaseLabelCs(display.breathingPhase)}
          </Text>
          <Text className="text-center text-[15px] leading-[20px] text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
            {display.inRest
              ? `Dýchejte volně, další tempo za ${formatDurationCs(display.epochRemainingSec)}`
              : `${cz(epochConfig?.breathingRateBpm ?? 0, 2)} dechů/min · ještě ${formatDurationCs(display.epochRemainingSec)}`}
          </Text>

          <View className="mt-inset items-center" style={{ minHeight: 240, justifyContent: "center" }}>
            {display.inRest ? (
              <Text className="px-margin text-center text-[17px] leading-[22px] text-muted-foreground">
                Odpočívejte a dýchejte vlastním tempem.
              </Text>
            ) : (
              <BreathingPacer
                type={prefs.pacerType}
                plan={plan}
                phase={display.breathingPhase}
                progress={display.phaseProgress}
                level={display.circleLevel}
                remaining={display.phaseRemainingSec}
              />
            )}
          </View>

          {connectionState !== "streaming" ? (
            <View className="mt-item">
              <Note tone="bad">
                Senzor: {formatConnectionStateCs(connectionState).toLowerCase()}. Výpadek se zaznamená, spojení se obnovuje.
              </Note>
            </View>
          ) : null}

          <View className="mt-inset flex-row gap-inset">
            <Reading label="Tep" value={currentHrBpm !== null ? String(currentHrBpm) : "—"} unit="/min" />
            <Reading label="Uložené RR" value={String(display.recordedRRCount)} />
            <Reading label="Kvalita" value={String(streamQualityPercent)} unit="%" />
          </View>
        </View>

        <View className="mt-inset">
          <Strip
            values={recentRR.slice(-40).map((r) => r.rrMs)}
            height={96}
            accessibilityLabel="Průběžný záznam RR intervalů"
          />
        </View>

        <View style={readable} className="mt-inset px-margin">
          <SegmentedControl<PacerType>
            options={[
              { label: "Kruh", value: "circle" },
              { label: "Křivka", value: "curve" },
            ]}
            value={prefs.pacerType}
            onChange={(pacerType) => setPrefs({ pacerType })}
          />
        </View>
      </ScrollView>

      <View className="bg-background px-margin pt-item" style={{ paddingBottom: insets.bottom + space.item }}>
        <View style={readable} className="gap-stack">
          <Button className="min-h-[52px]" onPress={paused ? resume : pause}>
            {paused ? "Pokračovat" : "Pozastavit"}
          </Button>
          <View className="flex-row gap-stack">
            <Button variant="tinted" className="flex-1" onPress={repeatEpoch}>
              Opakovat tempo
            </Button>
            <Button variant="tinted" className="flex-1" onPress={skipEpoch}>
              Přeskočit tempo
            </Button>
          </View>
          <Button variant="ghost" accessibilityLabel="Ukončit měření a uložit data" onPress={() => finalize("interrupted")}>
            Ukončit a uložit
          </Button>
        </View>
      </View>
    </View>
  );
}
