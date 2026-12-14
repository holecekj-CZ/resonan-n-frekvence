import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  SkipForward,
  Square,
  Volume2,
  VolumeX,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatConnectionStateCs, useDevice, type LiveRRSample } from "@/lib/device/DeviceContext";
import { playPhaseCue, type CuePreferences } from "@/lib/device/audioCues";
import {
  DEFAULT_ANALYSIS_CONFIG,
  SOFTWARE_VERSION,
  type BreathingPhase,
  type DeviceConnectionEvent,
  type EpochPhaseType,
  type EpochRecord,
  type PhaseEvent,
  type ProtocolConfig,
  type RRIntervalRecord,
  type SessionRecord,
} from "@/lib/domain/types";
import {
  computeCyclePlan,
  computeProtocolTotalDurationSeconds,
  evaluatePacerAtMs,
  formatDurationCs,
  formatPhaseLabelCs,
} from "@/lib/domain/pacer";
import {
  loadProtocols,
  saveActiveSessionCheckpoint,
  saveSession,
} from "@/lib/storage/store";
import { evaluateSessionResonance } from "@/lib/analysis/resonance";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  YAxis,
  XAxis,
  Tooltip,
} from "recharts";
import { toast } from "sonner";

export const Route = createFileRoute("/measure")({
  validateSearch: (search: Record<string, unknown>): { protocolId?: string; repeatEpochBpm?: number } => {
    const out: { protocolId?: string; repeatEpochBpm?: number } = {};
    if (typeof search["protocolId"] === "string" && search["protocolId"].length > 0) {
      out.protocolId = search["protocolId"];
    }
    if (typeof search["repeatEpochBpm"] === "number" && Number.isFinite(search["repeatEpochBpm"])) {
      out.repeatEpochBpm = search["repeatEpochBpm"];
    } else if (typeof search["repeatEpochBpm"] === "string") {
      const parsed = Number(search["repeatEpochBpm"]);
      if (Number.isFinite(parsed)) out.repeatEpochBpm = parsed;
    }
    return out;
  },
  head: () => ({
    meta: [
      { title: "Měření a dechový pacer | Rezonance HRV" },
      {
        name: "description",
        content:
          "Předtestová kontrola, přesný dechový pacer s monotónním časováním a průběžný záznam RR intervalů z Polar H10.",
      },
      { property: "og:title", content: "Měření a dechový pacer | Rezonance HRV" },
      {
        property: "og:description",
        content: "Řízené pomalé dýchání s vizuálním a zvukovým pacerem a záznamem RR intervalů.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: MeasurePage,
});

interface ActiveRunDisplay {
  epochIndex: number;
  inRest: boolean;
  epochPhaseType: EpochPhaseType;
  breathingPhase: BreathingPhase;
  phaseRemainingSec: number;
  circleLevel: number;
  epochRemainingSec: number;
  totalRemainingSec: number;
  recordedRRCount: number;
}

function MeasurePage() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const {
    connectionState,
    deviceId,
    deviceName,
    deviceSource,
    isSimulated,
    currentHrBpm,
    streamQualityPercent,
    recentRR,
    startSimulator,
    updateSimulatorSettings,
    subscribeRR,
    subscribeConnectionEvents,
  } = useDevice();

  const [protocols, setProtocols] = useState<ProtocolConfig[]>([]);
  const [selectedProtocolId, setSelectedProtocolId] = useState<string>("");
  const [userReadyConfirmed, setUserReadyConfirmed] = useState(false);
  const [cues, setCues] = useState<CuePreferences>({
    soundEnabled: true,
    voiceEnabled: false,
    hapticsEnabled: false,
  });

  const [mode, setMode] = useState<"precheck" | "running" | "paused">("precheck");
  const [display, setDisplay] = useState<ActiveRunDisplay>({
    epochIndex: 0,
    inRest: false,
    epochPhaseType: "adaptation",
    breathingPhase: "inhale",
    phaseRemainingSec: 0,
    circleLevel: 0,
    epochRemainingSec: 0,
    totalRemainingSec: 0,
    recordedRRCount: 0,
  });

  // Refs for monotonic timing & lossless RR recording decoupled from React renders
  const sessionRef = useRef<SessionRecord | null>(null);
  const rrSeqRef = useRef(0);
  const epochIdxRef = useRef(0);
  const inRestRef = useRef(false);
  const stageStartPerfRef = useRef(0);
  const pausedElapsedMsRef = useRef(0);
  const sessionStartPerfRef = useRef(0);
  const lastPhaseRef = useRef<BreathingPhase | null>(null);
  const lastPhaseStartMsRef = useRef(0);
  const pausedRef = useRef(false);
  const runningRef = useRef(false);
  const cuesRef = useRef(cues);
  cuesRef.current = cues;

  useEffect(() => {
    const loaded = loadProtocols();
    setProtocols(loaded);
    if (search.protocolId && loaded.some((p) => p.id === search.protocolId)) {
      setSelectedProtocolId(search.protocolId);
    } else if (loaded[0]) {
      setSelectedProtocolId(loaded[0].id);
    }
  }, [search.protocolId]);

  const activeProtocol = useMemo(() => {
    const found = protocols.find((p) => p.id === selectedProtocolId) ?? null;
    if (!found) return null;
    if (search.repeatEpochBpm && Number.isFinite(search.repeatEpochBpm)) {
      const filtered = found.epochs.filter(
        (e) => Math.abs(e.breathingRateBpm - search.repeatEpochBpm!) < 0.01,
      );
      if (filtered.length > 0) {
        return {
          ...found,
          name: `${found.name} (opakování ${search.repeatEpochBpm.toFixed(2)} BPM)`,
          epochs: filtered,
        };
      }
    }
    return found;
  }, [protocols, search.repeatEpochBpm, selectedProtocolId]);

  const logSessionEvent = useCallback(
    (eventType: DeviceConnectionEvent["eventType"], description: string) => {
      if (!sessionRef.current) return;
      sessionRef.current.connectionEvents.push({
        id: `sev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        sessionId: sessionRef.current.id,
        timestampMs: Math.max(0, performance.now() - sessionStartPerfRef.current),
        isoTime: new Date().toISOString(),
        eventType,
        description,
      });
    },
    [],
  );

  const finalizeSession = useCallback(
    (finalStatus: "completed" | "interrupted") => {
      runningRef.current = false;
      pausedRef.current = false;
      const sess = sessionRef.current;
      if (!sess) return;

      const nowRelMs = Math.max(0, performance.now() - sessionStartPerfRef.current);
      sess.durationSeconds = Math.round(nowRelMs / 1000);
      sess.status = finalStatus;

      // Mark active epoch end if still open
      const curEp = sess.epochs[epochIdxRef.current];
      if (curEp && curEp.endTimestampMs === null) {
        curEp.endTimestampMs = nowRelMs;
        curEp.status = finalStatus === "completed" ? "completed" : "interrupted";
      }

      const { updatedRR, artifactEvents, evaluation } = evaluateSessionResonance(sess);
      const completedSession: SessionRecord = {
        ...sess,
        rrIntervals: updatedRR,
        artifactEvents,
        evaluation,
      };

      saveSession(completedSession);
      saveActiveSessionCheckpoint(null);
      sessionRef.current = null;
      setMode("precheck");

      toast.success(
        finalStatus === "completed"
          ? "Měření dokončeno a vyhodnoceno."
          : "Měření přerušeno — dosud naměřená surová RR data byla bezpečně uložena.",
      );
      void navigate({ to: "/results/$sessionId", params: { sessionId: completedSession.id } });
    },
    [navigate],
  );

  // Subscribe to RR stream & connection events while measurement is active
  useEffect(() => {
    const unsubRR = subscribeRR((sample: LiveRRSample) => {
      if (!runningRef.current || !sessionRef.current) return;
      const sess = sessionRef.current;
      const relMs = Math.max(0, sample.timestampMs - sessionStartPerfRef.current);

      let epochId = "rest";
      let phaseType: EpochPhaseType = "rest";

      if (!inRestRef.current) {
        const curEp = sess.epochs[epochIdxRef.current];
        if (curEp) {
          epochId = curEp.id;
          const stageElapsedSec =
            (pausedRef.current
              ? pausedElapsedMsRef.current
              : performance.now() - stageStartPerfRef.current) / 1000;
          phaseType = stageElapsedSec < curEp.adaptationDurationSeconds ? "adaptation" : "analysis";
        }
      }

      rrSeqRef.current += 1;
      const rec: RRIntervalRecord = {
        id: `rr-${sess.id}-${rrSeqRef.current}`,
        sessionId: sess.id,
        epochId,
        phaseType,
        sequenceNumber: rrSeqRef.current,
        timestampMs: relMs,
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

      // Periodic incremental persistence every 15 beats so data survives unexpected tab close
      if (rrSeqRef.current % 15 === 0) {
        saveActiveSessionCheckpoint(sess);
      }
    });

    const unsubConn = subscribeConnectionEvents((ev) => {
      if (!runningRef.current || !sessionRef.current) return;
      sessionRef.current.connectionEvents.push({
        ...ev,
        sessionId: sessionRef.current.id,
        timestampMs: Math.max(0, performance.now() - sessionStartPerfRef.current),
      });
    });

    return () => {
      unsubRR();
      unsubConn();
    };
  }, [subscribeConnectionEvents, subscribeRR]);

  // Monotonic pacer loop (interval + performance.now so timing continues accurately even if throttled)
  useEffect(() => {
    if (mode !== "running") return;

    const tick = () => {
      if (!runningRef.current || pausedRef.current || !sessionRef.current) return;
      const sess = sessionRef.current;
      const snapshot = sess.protocolSnapshot;
      const idx = epochIdxRef.current;
      const epConfig = snapshot.epochs[idx];
      const epRec = sess.epochs[idx];
      if (!epConfig || !epRec) {
        finalizeSession("completed");
        return;
      }

      const nowPerf = performance.now();
      const stageElapsedMs = nowPerf - stageStartPerfRef.current;
      const stageElapsedSec = stageElapsedMs / 1000;

      // Remaining total time estimate
      let futureSec = 0;
      for (let i = idx + 1; i < snapshot.epochs.length; i++) {
        const nextEp = snapshot.epochs[i]!;
        futureSec += nextEp.totalDurationSeconds;
        if (i < snapshot.epochs.length - 1) futureSec += nextEp.recoveryAfterSeconds;
      }

      if (inRestRef.current) {
        const restDuration = epConfig.recoveryAfterSeconds;
        const restRem = Math.max(0, restDuration - stageElapsedSec);
        if (restRem <= 0) {
          // Move to next epoch
          inRestRef.current = false;
          epochIdxRef.current = idx + 1;
          const nextEpRec = sess.epochs[idx + 1];
          const nextEpConf = snapshot.epochs[idx + 1];
          if (!nextEpRec || !nextEpConf) {
            finalizeSession("completed");
            return;
          }
          nextEpRec.startTimestampMs = nowPerf - sessionStartPerfRef.current;
          stageStartPerfRef.current = nowPerf;
          lastPhaseRef.current = null;
          if (isSimulated) {
            updateSimulatorSettings({ activeBreathingBpm: nextEpConf.breathingRateBpm });
          }
          saveActiveSessionCheckpoint(sess);
          return;
        }

        setDisplay({
          epochIndex: idx,
          inRest: true,
          epochPhaseType: "rest",
          breathingPhase: "rest",
          phaseRemainingSec: restRem,
          circleLevel: 0.35,
          epochRemainingSec: restRem,
          totalRemainingSec: restRem + futureSec,
          recordedRRCount: sess.rrIntervals.length,
        });
        return;
      }

      // Active breathing epoch
      const epochRem = Math.max(0, epConfig.totalDurationSeconds - stageElapsedSec);
      if (epochRem <= 0) {
        epRec.endTimestampMs = nowPerf - sessionStartPerfRef.current;
        epRec.status = "completed";
        saveActiveSessionCheckpoint(sess);

        const hasNext = idx + 1 < snapshot.epochs.length;
        if (!hasNext) {
          finalizeSession("completed");
          return;
        }

        if (epConfig.recoveryAfterSeconds > 0) {
          inRestRef.current = true;
          stageStartPerfRef.current = nowPerf;
          lastPhaseRef.current = "rest";
          playPhaseCue("rest", cuesRef.current);
        } else {
          epochIdxRef.current = idx + 1;
          const nextRec = sess.epochs[idx + 1]!;
          const nextConf = snapshot.epochs[idx + 1]!;
          nextRec.startTimestampMs = nowPerf - sessionStartPerfRef.current;
          stageStartPerfRef.current = nowPerf;
          lastPhaseRef.current = null;
          if (isSimulated) {
            updateSimulatorSettings({ activeBreathingBpm: nextConf.breathingRateBpm });
          }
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
      const pacerState = evaluatePacerAtMs(stageElapsedMs, plan);

      if (lastPhaseRef.current !== pacerState.phase) {
        const relNow = nowPerf - sessionStartPerfRef.current;
        if (lastPhaseRef.current !== null) {
          const ev: PhaseEvent = {
            id: `pe-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            epochId: epRec.id,
            timestampMs: relNow,
            phase: lastPhaseRef.current,
            plannedDurationSeconds: pacerState.phaseDurationSeconds,
            actualDurationSeconds: Math.max(0, (relNow - lastPhaseStartMsRef.current) / 1000),
          };
          sess.phaseEvents.push(ev);
        }
        lastPhaseRef.current = pacerState.phase;
        lastPhaseStartMsRef.current = relNow;
        playPhaseCue(pacerState.phase, cuesRef.current);
      }

      const recoveryThis =
        idx < snapshot.epochs.length - 1 ? epConfig.recoveryAfterSeconds : 0;

      setDisplay({
        epochIndex: idx,
        inRest: false,
        epochPhaseType:
          stageElapsedSec < epConfig.adaptationDurationSeconds ? "adaptation" : "analysis",
        breathingPhase: pacerState.phase,
        phaseRemainingSec: pacerState.phaseRemainingSeconds,
        circleLevel: pacerState.circleLevel,
        epochRemainingSec: epochRem,
        totalRemainingSec: epochRem + recoveryThis + futureSec,
        recordedRRCount: sess.rrIntervals.length,
      });
    };

    const timer = window.setInterval(tick, 50);
    return () => window.clearInterval(timer);
  }, [finalizeSession, isSimulated, mode, updateSimulatorSettings]);

  const handleStartTest = () => {
    if (!activeProtocol || activeProtocol.epochs.length === 0) {
      toast.error("Vyberte platný testovací protokol.");
      return;
    }
    if (connectionState !== "streaming") {
      toast.error("Nejprve připojte Polar H10 nebo spusťte simulátor RR streamu.");
      return;
    }

    const sessionId = `sess-${Date.now()}`;
    const snapshot = structuredClone(activeProtocol);
    const nowPerf = performance.now();

    const epochRecords: EpochRecord[] = snapshot.epochs.map((ep, i) => {
      const plan = computeCyclePlan(
        ep.breathingRateBpm,
        ep.inhaleRatio,
        ep.exhaleRatio,
        ep.holdAfterInhaleSeconds,
        ep.holdAfterExhaleSeconds,
      );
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
        startTimestampMs: i === 0 ? 0 : 0,
        endTimestampMs: null,
        status: "pending",
        qualityScore: 0,
      };
    });

    sessionRef.current = {
      id: sessionId,
      dateTimeIso: new Date().toISOString(),
      durationSeconds: 0,
      status: "in_progress",
      protocolId: snapshot.id,
      protocolSnapshot: snapshot,
      deviceId: deviceId ?? "unknown",
      deviceName: deviceName ?? "Neznámé zařízení",
      deviceSource: deviceSource ?? "simulator",
      isSimulated,
      notes: "",
      softwareVersion: SOFTWARE_VERSION,
      epochs: epochRecords,
      rrIntervals: [],
      artifactEvents: [],
      connectionEvents: [],
      phaseEvents: [],
      analysisConfig: structuredClone(DEFAULT_ANALYSIS_CONFIG),
      evaluation: null,
    };

    rrSeqRef.current = 0;
    epochIdxRef.current = 0;
    inRestRef.current = false;
    sessionStartPerfRef.current = nowPerf;
    stageStartPerfRef.current = nowPerf;
    lastPhaseRef.current = null;
    lastPhaseStartMsRef.current = 0;
    pausedRef.current = false;
    runningRef.current = true;

    if (isSimulated) {
      updateSimulatorSettings({ activeBreathingBpm: snapshot.epochs[0]!.breathingRateBpm });
    }

    logSessionEvent("streaming_started", `Test zahájen (${snapshot.name}).`);
    saveActiveSessionCheckpoint(sessionRef.current);
    setMode("running");
  };

  const handlePause = () => {
    pausedElapsedMsRef.current = performance.now() - stageStartPerfRef.current;
    pausedRef.current = true;
    logSessionEvent("paused", "Test pozastaven uživatelem.");
    setMode("paused");
  };

  const handleResume = () => {
    stageStartPerfRef.current = performance.now() - pausedElapsedMsRef.current;
    pausedRef.current = false;
    logSessionEvent("resumed", "Test obnoven uživatelem.");
    setMode("running");
  };

  const handleSkipEpoch = () => {
    const sess = sessionRef.current;
    if (!sess) return;
    const idx = epochIdxRef.current;
    const curEp = sess.epochs[idx];
    if (curEp) {
      curEp.endTimestampMs = performance.now() - sessionStartPerfRef.current;
      curEp.status = "skipped";
    }
    logSessionEvent("epoch_skipped", `Epocha #${idx + 1} přeskočena uživatelem.`);

    if (idx + 1 >= sess.epochs.length) {
      finalizeSession("completed");
      return;
    }

    inRestRef.current = false;
    epochIdxRef.current = idx + 1;
    const nextEp = sess.epochs[idx + 1]!;
    nextEp.startTimestampMs = performance.now() - sessionStartPerfRef.current;
    stageStartPerfRef.current = performance.now();
    lastPhaseRef.current = null;
    if (isSimulated) {
      updateSimulatorSettings({
        activeBreathingBpm: sess.protocolSnapshot.epochs[idx + 1]!.breathingRateBpm,
      });
    }
    toast.info(`Přechod na epochu #${idx + 2} (${nextEp.breathingRateBpm.toFixed(2)} BPM).`);
  };

  const handleRepeatEpoch = () => {
    const sess = sessionRef.current;
    if (!sess) return;
    const idx = epochIdxRef.current;
    const curEp = sess.epochs[idx];
    if (!curEp) return;
    // Keep already-recorded RR tagged under previous timestamps, restart epoch clock cleanly
    inRestRef.current = false;
    curEp.startTimestampMs = performance.now() - sessionStartPerfRef.current;
    stageStartPerfRef.current = performance.now();
    lastPhaseRef.current = null;
    logSessionEvent("epoch_repeated", `Epocha #${idx + 1} spuštěna znovu.`);
    toast.info(`Epocha #${idx + 1} (${curEp.breathingRateBpm.toFixed(2)} BPM) spuštěna od začátku.`);
  };

  const liveRrChartData = recentRR.slice(-36).map((r) => ({
    seq: r.sequence,
    rrMs: Math.round(r.rrMs),
  }));

  if (mode === "precheck") {
    const streamReady = connectionState === "streaming";
    const qualityOk = streamReady && streamQualityPercent >= 70;
    const protocolOk = activeProtocol !== null && activeProtocol.epochs.length > 0;
    const canStart = streamReady && protocolOk && userReadyConfirmed;

    return (
      <div className="space-y-6 max-w-4xl mx-auto">
        <div className="border-b border-border pb-4">
          <h1 className="text-2xl font-semibold tracking-tight">Předtestová kontrola</h1>
          <p className="text-sm text-muted-foreground">
            Ověřte připojení Polar H10, kvalitu RR streamu, zvolený protokol a bezpečnostní pokyny
            před zahájením měření.
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">1. Kontrola signálu a zařízení</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="flex items-center justify-between">
                <span>Připojení a RR stream</span>
                <Badge variant={streamReady ? "secondary" : "destructive"}>
                  {formatConnectionStateCs(connectionState)}
                </Badge>
              </div>
              <div className="flex items-center justify-between">
                <span>Aktuální HR</span>
                <span className="font-mono font-semibold tabular-nums">
                  {currentHrBpm !== null ? `${currentHrBpm} BPM` : "—"}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span>Kvalita RR signálu</span>
                <span className="font-mono font-semibold tabular-nums">
                  {streamReady ? `${streamQualityPercent} %` : "—"}
                </span>
              </div>

              {!streamReady && (
                <div className="flex flex-wrap gap-2 pt-2">
                  <Button asChild size="sm">
                    <Link to="/device">Připojit Polar H10</Link>
                  </Button>
                  <Button size="sm" variant="outline" onClick={startSimulator}>
                    Spustit simulátor RR
                  </Button>
                </div>
              )}

              {streamReady && !qualityOk && (
                <p className="text-xs text-signal-warn">
                  Kvalita signálu je nižší než 70 % — zkontrolujte navlhčení a utažení hrudního pásu.
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">2. Testovací protokol a pacer</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="space-y-1.5">
                <Label>Zvolený protokol</Label>
                <Select value={selectedProtocolId} onValueChange={setSelectedProtocolId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Vyberte protokol" />
                  </SelectTrigger>
                  <SelectContent>
                    {protocols.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name} ({p.epochs.length} ep.)
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {activeProtocol && (
                <div className="rounded-md bg-muted/60 p-2.5 text-xs space-y-1">
                  <div>
                    Frekvence:{" "}
                    <span className="font-mono">
                      {activeProtocol.epochs.map((e) => `${e.breathingRateBpm.toFixed(2)}`).join(", ")}{" "}
                      BPM
                    </span>
                  </div>
                  <div>
                    Celková odhadovaná délka:{" "}
                    <strong className="font-mono">
                      {formatDurationCs(computeProtocolTotalDurationSeconds(activeProtocol))}
                    </strong>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-3 gap-2 pt-1 text-xs">
                <label className="flex items-center gap-1.5">
                  <Switch
                    checked={cues.soundEnabled}
                    onCheckedChange={(v) => setCues((c) => ({ ...c, soundEnabled: v }))}
                  />
                  <span>Zvuk</span>
                </label>
                <label className="flex items-center gap-1.5">
                  <Switch
                    checked={cues.voiceEnabled}
                    onCheckedChange={(v) => setCues((c) => ({ ...c, voiceEnabled: v }))}
                  />
                  <span>Hlas</span>
                </label>
                <label className="flex items-center gap-1.5">
                  <Switch
                    checked={cues.hapticsEnabled}
                    onCheckedChange={(v) => setCues((c) => ({ ...c, hapticsEnabled: v }))}
                  />
                  <span>Vibrace</span>
                </label>
              </div>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="h-4 w-4 text-primary" />
              3. Bezpečnostní instrukce před zahájením testu
            </CardTitle>
            <CardDescription>
              Test můžete kdykoli jedním klepnutím okamžitě ukončit — dosud naměřená RR data se neztratí.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <ul className="grid gap-1.5 sm:grid-cols-2 text-sm text-muted-foreground list-disc pl-5">
              <li>Dýchejte přirozeně a uvolněně.</li>
              <li>Nevynucujte zbytečně hluboké nádechy.</li>
              <li>Nezvětšujte záměrně dechový objem (prevence hyperventilace).</li>
              <li>Neprovádějte dlouhé zádrže dechu.</li>
              <li>Během měření se snažte klidně sedět a nehýbat se.</li>
              <li>Při závrati, dušnosti nebo nepříjemných pocitech test okamžitě ukončete.</li>
            </ul>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-border pt-4">
              <label className="flex items-center gap-2.5 text-sm font-medium cursor-pointer">
                <Switch checked={userReadyConfirmed} onCheckedChange={setUserReadyConfirmed} />
                <span>Přečetl(a) jsem instrukce a jsem připraven(a) zahájit test</span>
              </label>

              <Button size="lg" disabled={!canStart} onClick={handleStartTest}>
                <Play className="h-4 w-4" />
                Zahájit měření
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const curSession = sessionRef.current;
  const curEpochConfig = curSession?.protocolSnapshot.epochs[display.epochIndex];
  const circlePx = Math.round(128 + display.circleLevel * 96);

  return (
    <div className="space-y-5 max-w-4xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-4 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="font-mono">
            Epocha {display.epochIndex + 1} / {curSession?.epochs.length ?? 0}
          </Badge>
          <Badge
            variant={
              display.epochPhaseType === "analysis"
                ? "default"
                : display.epochPhaseType === "adaptation"
                  ? "secondary"
                  : "outline"
            }
          >
            {display.epochPhaseType === "adaptation"
              ? "Adaptační fáze"
              : display.epochPhaseType === "analysis"
                ? "Analytická fáze"
                : "Přestávka (bez paceru)"}
          </Badge>
          {isSimulated && (
            <Badge className="bg-signal-simulated text-signal-simulated-foreground hover:bg-signal-simulated">
              Simulovaná data
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-4 font-mono tabular-nums">
          <span>
            Epocha: <strong>{formatDurationCs(display.epochRemainingSec)}</strong>
          </span>
          <span>
            Zbývá celkem: <strong>{formatDurationCs(display.totalRemainingSec)}</strong>
          </span>
          <button
            type="button"
            onClick={() => setCues((c) => ({ ...c, soundEnabled: !c.soundEnabled }))}
            className="text-muted-foreground hover:text-foreground"
            aria-label="Přepnout zvuk"
          >
            {cues.soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {connectionState !== "streaming" && (
        <div className="flex items-center gap-2 rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-sm text-destructive">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>
            Stav připojení: {formatConnectionStateCs(connectionState)}. Měření zaznamenává výpadek a
            pokouší se obnovit RR stream.
          </span>
        </div>
      )}

      {/* Minimalist visual breathing pacer */}
      <Card>
        <CardContent className="py-8 flex flex-col items-center justify-center gap-6">
          <div className="text-center space-y-1">
            <div className="font-mono text-sm font-medium text-muted-foreground tabular-nums">
              {display.inRest
                ? "Volné klidové dýchání"
                : `${curEpochConfig?.breathingRateBpm.toFixed(2) ?? "—"} dechů / min (BPM)`}
            </div>
            <div className="text-3xl font-semibold tracking-tight text-foreground">
              {formatPhaseLabelCs(display.breathingPhase)}
            </div>
          </div>

          <div className="relative flex h-60 w-60 items-center justify-center">
            <div className="absolute h-56 w-56 rounded-full border border-dashed border-border" />
            <div
              className="flex items-center justify-center rounded-full transition-[width,height] duration-75 ease-linear shadow-sm"
              style={{
                width: `${circlePx}px`,
                height: `${circlePx}px`,
                backgroundColor:
                  display.breathingPhase === "inhale"
                    ? "color-mix(in oklab, var(--signal-inhale) 24%, transparent)"
                    : display.breathingPhase === "exhale"
                      ? "color-mix(in oklab, var(--signal-exhale) 20%, transparent)"
                      : "color-mix(in oklab, var(--muted) 80%, transparent)",
                border: `2px solid ${
                  display.breathingPhase === "inhale"
                    ? "var(--signal-inhale)"
                    : display.breathingPhase === "exhale"
                      ? "var(--signal-exhale)"
                      : "var(--border)"
                }`,
              }}
            >
              <span className="font-mono text-2xl font-semibold tabular-nums text-foreground">
                {display.phaseRemainingSec.toFixed(1)} s
              </span>
            </div>
          </div>

          <div className="grid w-full max-w-md grid-cols-3 gap-3 rounded-lg border border-border bg-muted/30 p-3 text-center">
            <div>
              <div className="text-[11px] text-muted-foreground">Aktuální HR</div>
              <div className="font-mono text-xl font-semibold tabular-nums text-primary">
                {currentHrBpm !== null ? `${currentHrBpm} BPM` : "—"}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-muted-foreground">Uložené RR</div>
              <div className="font-mono text-xl font-semibold tabular-nums">
                {display.recordedRRCount}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-muted-foreground">Kvalita</div>
              <div className="font-mono text-xl font-semibold tabular-nums">
                {streamQualityPercent} %
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Live RR strip */}
      <Card>
        <CardHeader className="py-3">
          <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
            Průběžný RR tachogram (ms)
          </CardTitle>
        </CardHeader>
        <CardContent className="pb-3">
          <div className="h-32 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={liveRrChartData} margin={{ top: 4, right: 8, bottom: 4, left: 0 }}>
                <XAxis dataKey="seq" hide />
                <YAxis domain={["auto", "auto"]} tick={{ fontSize: 10 }} width={42} />
                <Tooltip formatter={(v: number) => [`${v} ms`, "RR"]} />
                <Line
                  type="monotone"
                  dataKey="rrMs"
                  stroke="var(--primary)"
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>

      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          {mode === "running" ? (
            <Button variant="outline" onClick={handlePause}>
              <Pause className="h-4 w-4" />
              Pozastavit
            </Button>
          ) : (
            <Button onClick={handleResume}>
              <Play className="h-4 w-4" />
              Pokračovat
            </Button>
          )}
          <Button variant="outline" onClick={handleRepeatEpoch}>
            <RotateCcw className="h-4 w-4" />
            Opakovat epochu
          </Button>
          <Button variant="outline" onClick={handleSkipEpoch}>
            <SkipForward className="h-4 w-4" />
            Přeskočit epochu
          </Button>
        </div>

        <Button variant="destructive" onClick={() => finalizeSession("interrupted")}>
          <Square className="h-4 w-4" />
          Okamžitě ukončit a uložit data
        </Button>
      </div>
    </div>
  );
}