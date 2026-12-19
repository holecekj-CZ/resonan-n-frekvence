import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  FileJson,
  Info,
  RotateCcw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { getSessionById, saveSession } from "@/lib/storage/store";
import { downloadSessionCsv, downloadSessionJson } from "@/lib/storage/export";
import { evaluateSessionResonance } from "@/lib/analysis/resonance";
import { ANALYSIS_VERSION } from "@/lib/domain/types";
import type { SessionRecord } from "@/lib/domain/types";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
  ReferenceArea,
} from "recharts";
import { toast } from "sonner";

export const Route = createFileRoute("/results/$sessionId")({
  head: () => ({
    meta: [
      { title: "Výsledky analýzy | Rezonance HRV" },
      {
        name: "description",
        content:
          "Kandidátní individuální rezonanční frekvence, grafy HR/RR, Welch PSD spektrum, porovnání epoch a kontrola artefaktů.",
      },
      { property: "og:title", content: "Výsledky analýzy | Rezonance HRV" },
      {
        property: "og:description",
        content: "Detailní vyhodnocení HRV a kandidátní rezonanční frekvence dýchání.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ResultsPage,
});

function ResultsPage() {
  const { sessionId } = Route.useParams();
  const navigate = useNavigate();
  const [session, setSession] = useState<SessionRecord | null>(null);
  const [selectedEpochId, setSelectedEpochId] = useState<string>("");
  const [showRawOverlay, setShowRawOverlay] = useState(true);

  useEffect(() => {
    let loaded = getSessionById(sessionId);
    // Results computed by an older method are recomputed from the untouched raw RR data.
    if (loaded?.evaluation && loaded.evaluation.analysisVersion !== ANALYSIS_VERSION) {
      const { updatedRR, artifactEvents, evaluation: nextEval } = evaluateSessionResonance(loaded);
      loaded = { ...loaded, rrIntervals: updatedRR, artifactEvents, evaluation: nextEval };
      saveSession(loaded);
      toast.info("Výsledky byly přepočítány novější metodou vyhodnocení.");
    }
    setSession(loaded);
    if (loaded?.evaluation?.candidateEpochId) {
      setSelectedEpochId(loaded.evaluation.candidateEpochId);
    } else if (loaded?.epochs[0]) {
      setSelectedEpochId(loaded.epochs[0].id);
    }
  }, [sessionId]);

  const evaluation = session?.evaluation ?? null;

  const selectedEpoch = useMemo(
    () => session?.epochs.find((e) => e.id === selectedEpochId) ?? session?.epochs[0] ?? null,
    [selectedEpochId, session],
  );

  const selectedEpochAnalysis = useMemo(
    () => evaluation?.epochResults.find((r) => r.epochId === selectedEpoch?.id) ?? null,
    [evaluation, selectedEpoch],
  );

  const epochRR = useMemo(() => {
    if (!session || !selectedEpoch) return [];
    return session.rrIntervals
      .filter((r) => r.epochId === selectedEpoch.id)
      .sort((a, b) => a.sequenceNumber - b.sequenceNumber);
  }, [selectedEpoch, session]);

  const handleToggleArtifactOverride = (rrId: string, currentlyArtifact: boolean) => {
    if (!session) return;
    const updatedRRList = session.rrIntervals.map((r) =>
      r.id === rrId
        ? { ...r, manualOverride: (currentlyArtifact ? "cleared" : "flagged") as "cleared" | "flagged" }
        : r,
    );
    const draft: SessionRecord = { ...session, rrIntervals: updatedRRList };
    const { updatedRR, artifactEvents, evaluation: nextEval } = evaluateSessionResonance(draft);
    const saved: SessionRecord = {
      ...draft,
      rrIntervals: updatedRR,
      artifactEvents,
      evaluation: nextEval,
    };
    saveSession(saved);
    setSession(saved);
    toast.success("Korekce artefaktu uložena a analýza přepočítána.");
  };

  if (!session) {
    return (
      <div className="space-y-4 py-12 text-center">
        <h1 className="text-xl font-semibold">Relace nebyla nalezena</h1>
        <Button asChild variant="outline">
          <Link to="/history">Zpět do historie</Link>
        </Button>
      </div>
    );
  }

  const freqComparisonData = [...(evaluation?.epochResults ?? [])]
    .sort((a, b) => a.breathingRateBpm - b.breathingRateBpm)
    .map((r) => ({
      bpmLabel: `${r.breathingRateBpm.toFixed(2)}`,
      bpm: r.breathingRateBpm,
      score: r.compositeScore,
      ampHr: Number(r.oscillation.medianPeakToTroughHR.toFixed(1)),
      lfPower: Math.round(r.spectral.lfPowerMs2),
      quality: r.quality.qualityScore,
    }));

  const firstTs = epochRR[0]?.timestampMs ?? 0;
  const timeSeriesData = epochRR.map((r) => {
    const tSec = Number(((r.timestampMs - firstTs) / 1000).toFixed(1));
    const hrClean = r.cleanedRR ? Number((60000 / r.cleanedRR).toFixed(1)) : null;
    const hrRaw = Number((60000 / r.rrMilliseconds).toFixed(1));
    return {
      tSec,
      rawRR: Math.round(r.rrMilliseconds),
      cleanNN: r.cleanedRR ? Math.round(r.cleanedRR) : null,
      hrClean,
      hrRaw,
      phaseType: r.phaseType,
      artifact: r.artifactFlag,
    };
  });

  const adaptationEndSec =
    selectedEpoch && epochRR.length > 0 ? selectedEpoch.adaptationDurationSeconds : 0;

  const psdData = (selectedEpochAnalysis?.spectral.psd ?? [])
    .filter((p) => p.frequencyHz <= 0.4)
    .map((p) => ({
      hz: Number(p.frequencyHz.toFixed(3)),
      power: Number(p.powerMs2Hz.toFixed(1)),
    }));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border pb-4">
        <div className="space-y-1">
          <Link
            to="/history"
            className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Zpět do historie
          </Link>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">{session.protocolSnapshot.name}</h1>
            <Badge variant={session.status === "completed" ? "secondary" : "destructive"}>
              {session.status === "completed" ? "Dokončeno" : "Přerušeno"}
            </Badge>
            {session.isSimulated && (
              <Badge className="bg-signal-simulated text-signal-simulated-foreground hover:bg-signal-simulated">
                Simulovaná data
              </Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            {new Date(session.dateTimeIso).toLocaleString("cs-CZ")} · {session.deviceName} ·{" "}
            {session.rrIntervals.length} surových RR intervalů · v{session.softwareVersion}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              void navigate({ to: "/measure", search: { protocolId: session.protocolId } })
            }
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Opakovat celý test
          </Button>
          <Button size="sm" variant="outline" onClick={() => downloadSessionCsv(session)}>
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </Button>
          <Button size="sm" onClick={() => downloadSessionJson(session)}>
            <FileJson className="h-3.5 w-3.5" />
            Export JSON
          </Button>
        </div>
      </div>

      {/* Candidate Resonance Frequency Summary */}
      <Card className="border-primary/30">
        <CardHeader className="pb-3">
          <CardDescription>
            Kandidátní individuální rezonanční frekvence odhadnutá z HR/RR/HRV odpovědi
          </CardDescription>
          <div className="flex flex-wrap items-baseline justify-between gap-4">
            <CardTitle className="font-mono text-3xl sm:text-4xl tabular-nums text-primary">
              {evaluation?.candidateFrequencyBpm !== null &&
              evaluation?.candidateFrequencyBpm !== undefined
                ? `${evaluation.candidateFrequencyBpm.toFixed(2)} BPM`
                : "Nelze spolehlivě určit"}
              {evaluation?.uncertaintyBpm !== null &&
                evaluation?.uncertaintyBpm !== undefined && (
                  <span className="ml-2 text-base font-normal text-muted-foreground">
                    ± {evaluation.uncertaintyBpm.toFixed(2)} BPM
                  </span>
                )}
            </CardTitle>
            <div className="flex flex-wrap gap-2 text-xs">
              {evaluation?.runnerUpFrequencyBpm !== null &&
                evaluation?.runnerUpFrequencyBpm !== undefined && (
                  <Badge variant="outline" className="font-mono">
                    2. nejlepší: {evaluation.runnerUpFrequencyBpm.toFixed(2)} BPM
                  </Badge>
                )}
              <Badge variant="secondary">
                Spolehlivost:{" "}
                {evaluation?.confidence === "high"
                  ? "Vysoká"
                  : evaluation?.confidence === "medium"
                    ? "Střední"
                    : evaluation?.confidence === "low"
                      ? "Nízká"
                      : "Nedostatečná"}
              </Badge>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {evaluation && evaluation.selectionReasons.length > 0 && (
            <div className="space-y-1">
              <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Podklady pro výběr
              </div>
              <ul className="space-y-1 text-xs text-foreground">
                {evaluation.selectionReasons.map((reason, i) => (
                  <li key={i} className="flex items-start gap-1.5">
                    <CheckCircle2 className="h-3.5 w-3.5 text-signal-good shrink-0 mt-0.5" />
                    <span>{reason}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {evaluation && evaluation.warnings.length > 0 && (
            <div className="rounded-md border border-signal-warn/40 bg-signal-simulated/40 p-3 space-y-1 text-xs text-signal-simulated-foreground">
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-3.5 w-3.5" />
                Upozornění a nejistota výsledku
              </div>
              {evaluation.warnings.map((w, i) => (
                <div key={i}>• {w}</div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Frequency comparison charts */}
      {freqComparisonData.length > 0 && (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Kompozitní skóre podle frekvence</CardTitle>
              <CardDescription className="text-xs">
                Vícekriteriální skóre (0–100 b., nastavitelné váhy)
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={freqComparisonData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                    <XAxis dataKey="bpmLabel" tick={{ fontSize: 11 }} unit=" BPM" />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                    <Tooltip formatter={(v: number) => [`${v} b.`, "Skóre"]} />
                    <Bar dataKey="score" fill="var(--chart-1)" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">Peak-to-trough amplituda HR</CardTitle>
              <CardDescription className="text-xs">
                Medián amplitudy oscilací tepové frekvence (BPM)
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={freqComparisonData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                    <XAxis dataKey="bpmLabel" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} unit=" BPM" />
                    <Tooltip formatter={(v: number) => [`${v} BPM`, "Amplituda HR"]} />
                    <Bar dataKey="ampHr" fill="var(--chart-2)" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">LF power (0,04–0,15 Hz)</CardTitle>
              <CardDescription className="text-xs">
                Spektrální výkon v LF pásmu (ms²) — není přímé BRS
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={freqComparisonData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                    <XAxis dataKey="bpmLabel" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip formatter={(v: number) => [`${v} ms²`, "LF power"]} />
                    <Bar dataKey="lfPower" fill="var(--chart-3)" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Epoch comparison table */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Porovnání všech testovaných epoch</CardTitle>
          <CardDescription>
            Kliknutím na řádek zobrazíte detailní časové a spektrální grafy dané epochy.
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Frekvence</TableHead>
                <TableHead className="text-right">Skóre</TableHead>
                <TableHead className="text-right">Amp HR (BPM)</TableHead>
                <TableHead className="text-right">LF power (ms²)</TableHead>
                <TableHead className="text-right">Dom. LF (Hz)</TableHead>
                <TableHead className="text-right">Koherence</TableHead>
                <TableHead className="text-right">Fáze (°)</TableHead>
                <TableHead className="text-right">SDNN (ms)</TableHead>
                <TableHead className="text-right">RMSSD (ms)*</TableHead>
                <TableHead className="text-right">Cykly</TableHead>
                <TableHead className="text-right">Artefakty</TableHead>
                <TableHead className="text-right">Kvalita</TableHead>
                <TableHead className="text-right">Akce</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(evaluation?.epochResults ?? []).map((r) => {
                const isBest = r.epochId === evaluation?.candidateEpochId;
                const isSelected = r.epochId === selectedEpoch?.id;
                return (
                  <TableRow
                    key={r.epochId}
                    onClick={() => setSelectedEpochId(r.epochId)}
                    className={`cursor-pointer ${isSelected ? "bg-accent/50" : ""}`}
                  >
                    <TableCell className="font-mono font-semibold tabular-nums">
                      {r.breathingRateBpm.toFixed(2)} BPM
                      {isBest && (
                        <Badge className="ml-2 text-[10px]" variant="default">
                          Kandidát
                        </Badge>
                      )}
                      {!r.quality.sufficientForConclusion && (
                        <Badge className="ml-2 text-[10px]" variant="destructive">
                          Vyřazeno
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right font-mono tabular-nums">
                      {r.compositeScore.toFixed(1)}
                    </TableCell>
                    <TableCell className="text-right font-mono tabular-nums">
                      {r.oscillation.medianPeakToTroughHR.toFixed(1)}
                    </TableCell>
                    <TableCell className="text-right font-mono tabular-nums">
                      {Math.round(r.spectral.lfPowerMs2)}
                    </TableCell>
                    <TableCell className="text-right font-mono tabular-nums">
                      {r.spectral.dominantLfFrequencyHz.toFixed(3)}
                    </TableCell>
                    <TableCell className="text-right font-mono tabular-nums">
                      {r.phase && r.phase.analyzedSeconds > 0 ? r.phase.coherence.toFixed(2) : "—"}
                    </TableCell>
                    <TableCell className="text-right font-mono tabular-nums">
                      {r.phase && r.phase.analyzedSeconds > 0
                        ? r.phase.phaseDegrees.toFixed(0)
                        : "—"}
                    </TableCell>
                    <TableCell className="text-right font-mono tabular-nums">
                      {r.timeDomain.sdnn.toFixed(1)}
                    </TableCell>
                    <TableCell className="text-right font-mono tabular-nums">
                      {r.timeDomain.rmssd.toFixed(1)}
                    </TableCell>
                    <TableCell className="text-right font-mono tabular-nums">
                      {r.oscillation.validCycleCount}
                    </TableCell>
                    <TableCell className="text-right font-mono tabular-nums">
                      {r.quality.artifactPercentage.toFixed(1)} %
                    </TableCell>
                    <TableCell className="text-right font-mono tabular-nums">
                      {r.quality.qualityScore} %
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-xs"
                        onClick={(e) => {
                          e.stopPropagation();
                          void navigate({
                            to: "/measure",
                            search: {
                              protocolId: session.protocolId,
                              repeatEpochBpm: r.breathingRateBpm,
                            },
                          });
                        }}
                      >
                        Opakovat
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <p className="mt-2 text-[11px] text-muted-foreground">
            * RMSSD a LF/HF jsou uváděny výhradně jako doplňkové ukazatele; nejsou samostatnou mírou
            rezonanční odpovědi ani přímým ukazatelem sympatovagální rovnováhy při pomalém dýchání.
          </p>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Koherence = nejvyšší korelace průběhu paceru s tepovou frekvencí (0–1). Fáze = posun
            tepové vlny vůči paceru; kladná hodnota znamená, že tep následuje za pacerem. Fáze je
            vztažena k paceru, nikoli k měřenému dechu.
          </p>
        </CardContent>
      </Card>

      {/* Detailed Epoch Charts & Artifact Inspector */}
      {selectedEpoch && selectedEpochAnalysis && (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle className="text-base">
                  Detail epochy: {selectedEpoch.breathingRateBpm.toFixed(2)} BPM
                </CardTitle>
                <CardDescription>
                  Adaptační fáze: {selectedEpoch.adaptationDurationSeconds} s (zvýrazněna) ·
                  Analytická fáze: {selectedEpoch.analysisDurationSeconds} s · Metoda spektra:
                  celoúsekový periodogram s Hannovým oknem (
                  {selectedEpochAnalysis.spectral.resamplingHz} Hz resampling, šířka hlavního laloku{" "}
                  {selectedEpochAnalysis.spectral.frequencyResolutionHz.toFixed(4)} Hz)
                </CardDescription>
              </div>
              <label className="flex items-center gap-2 text-xs">
                <Switch checked={showRawOverlay} onCheckedChange={setShowRawOverlay} />
                <span>Zobrazit surová (Raw) data</span>
              </label>
            </div>
          </CardHeader>
          <CardContent>
            <Tabs defaultValue="hr">
              <TabsList className="mb-4">
                <TabsTrigger value="hr">HR v čase</TabsTrigger>
                <TabsTrigger value="rr">RR intervaly (Raw vs NN)</TabsTrigger>
                <TabsTrigger value="psd">Spektrální hustota (PSD)</TabsTrigger>
                <TabsTrigger value="artifacts">
                  Kontrola artefaktů ({selectedEpochAnalysis.quality.suspectCount})
                </TabsTrigger>
              </TabsList>

              <TabsContent value="hr">
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={timeSeriesData} margin={{ top: 8, right: 16, bottom: 16, left: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                      <XAxis
                        dataKey="tSec"
                        type="number"
                        domain={["dataMin", "dataMax"]}
                        tick={{ fontSize: 11 }}
                        label={{ value: "Čas (s)", position: "insideBottom", offset: -8, fontSize: 11 }}
                      />
                      <YAxis
                        domain={["auto", "auto"]}
                        tick={{ fontSize: 11 }}
                        label={{ value: "HR (BPM)", angle: -90, position: "insideLeft", fontSize: 11 }}
                      />
                      {adaptationEndSec > 0 && (
                        <ReferenceArea
                          x1={0}
                          x2={adaptationEndSec}
                          fill="var(--muted)"
                          fillOpacity={0.55}
                        />
                      )}
                      <Tooltip />
                      <Legend />
                      {showRawOverlay && (
                        <Line
                          type="monotone"
                          dataKey="hrRaw"
                          name="Surové HR (BPM)"
                          stroke="var(--muted-foreground)"
                          strokeDasharray="3 3"
                          dot={false}
                          strokeWidth={1.2}
                        />
                      )}
                      <Line
                        type="monotone"
                        dataKey="hrClean"
                        name="Vyčištěné NN HR (BPM)"
                        stroke="var(--chart-1)"
                        dot={false}
                        strokeWidth={2}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </TabsContent>

              <TabsContent value="rr">
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={timeSeriesData} margin={{ top: 8, right: 16, bottom: 16, left: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                      <XAxis
                        dataKey="tSec"
                        type="number"
                        domain={["dataMin", "dataMax"]}
                        tick={{ fontSize: 11 }}
                        label={{ value: "Čas (s)", position: "insideBottom", offset: -8, fontSize: 11 }}
                      />
                      <YAxis
                        domain={["auto", "auto"]}
                        tick={{ fontSize: 11 }}
                        label={{ value: "RR (ms)", angle: -90, position: "insideLeft", fontSize: 11 }}
                      />
                      {adaptationEndSec > 0 && (
                        <ReferenceArea
                          x1={0}
                          x2={adaptationEndSec}
                          fill="var(--muted)"
                          fillOpacity={0.55}
                        />
                      )}
                      <Tooltip />
                      <Legend />
                      {showRawOverlay && (
                        <Line
                          type="monotone"
                          dataKey="rawRR"
                          name="Raw RR (ms)"
                          stroke="var(--chart-5)"
                          strokeDasharray="3 3"
                          dot={false}
                          strokeWidth={1.3}
                        />
                      )}
                      <Line
                        type="monotone"
                        dataKey="cleanNN"
                        name="Cleaned NN (ms)"
                        stroke="var(--chart-2)"
                        dot={false}
                        strokeWidth={2}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </TabsContent>

              <TabsContent value="psd">
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={psdData} margin={{ top: 8, right: 16, bottom: 16, left: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                      <XAxis
                        dataKey="hz"
                        type="number"
                        domain={[0, 0.4]}
                        tick={{ fontSize: 11 }}
                        label={{
                          value: "Frekvence (Hz) — LF pásmo 0,04–0,15 Hz zvýrazněno",
                          position: "insideBottom",
                          offset: -8,
                          fontSize: 11,
                        }}
                      />
                      <YAxis
                        tick={{ fontSize: 11 }}
                        label={{ value: "PSD (ms²/Hz)", angle: -90, position: "insideLeft", fontSize: 11 }}
                      />
                      <ReferenceArea x1={0.04} x2={0.15} fill="var(--accent)" fillOpacity={0.55} />
                      <Tooltip
                        formatter={(v: number) => [`${v} ms²/Hz`, "Výkonová hustota"]}
                        labelFormatter={(hz) => `${hz} Hz (${(Number(hz) * 60).toFixed(2)} BPM)`}
                      />
                      <Area
                        type="monotone"
                        dataKey="power"
                        stroke="var(--chart-1)"
                        fill="var(--chart-1)"
                        fillOpacity={0.2}
                        strokeWidth={2}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </TabsContent>

              <TabsContent value="artifacts">
                <div className="max-h-72 overflow-y-auto border border-border rounded-md">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>#</TableHead>
                        <TableHead>Fáze</TableHead>
                        <TableHead className="text-right">Raw RR (ms)</TableHead>
                        <TableHead className="text-right">NN (ms)</TableHead>
                        <TableHead>Stav / Důvod</TableHead>
                        <TableHead className="text-right">Manuální korekce</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {epochRR
                        .filter((r) => r.artifactFlag || r.manualOverride !== null)
                        .slice(0, 60)
                        .map((r) => (
                          <TableRow key={r.id}>
                            <TableCell className="font-mono text-xs">{r.sequenceNumber}</TableCell>
                            <TableCell className="text-xs">{r.phaseType}</TableCell>
                            <TableCell className="text-right font-mono text-xs">
                              {r.rrMilliseconds.toFixed(1)}
                            </TableCell>
                            <TableCell className="text-right font-mono text-xs">
                              {r.cleanedRR !== null
                                ? `${r.splitCount ? `${r.splitCount}× ` : ""}${r.cleanedRR.toFixed(1)}`
                                : "vyřazeno"}
                            </TableCell>
                            <TableCell className="text-xs text-muted-foreground">
                              {r.correctionReason ?? "Bez výhrad"}
                            </TableCell>
                            <TableCell className="text-right">
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 text-xs"
                                onClick={() => handleToggleArtifactOverride(r.id, r.artifactFlag)}
                              >
                                {r.artifactFlag ? "Schválit jako validní" : "Označit jako artefakt"}
                              </Button>
                            </TableCell>
                          </TableRow>
                        ))}
                      {epochRR.filter((r) => r.artifactFlag || r.manualOverride !== null).length ===
                        0 && (
                        <TableRow>
                          <TableCell colSpan={6} className="text-center text-xs text-muted-foreground py-6">
                            V této epoše nebyly detekovány žádné artefakty.
                          </TableCell>
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </div>
              </TabsContent>
            </Tabs>
          </CardContent>
        </Card>
      )}

      {/* Methodological Limitations */}
      <Card className="bg-muted/30">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-sm">
            <Info className="h-4 w-4 text-primary" />
            Metodická omezení a pravidla interpretace
          </CardTitle>
        </CardHeader>
        <CardContent className="text-xs text-muted-foreground space-y-1">
          <p>• Bez respiračního senzoru jsou dechové fáze odhadovány pouze podle dechového paceru.</p>
          <p>• Zvýšení LF power ani HRV samo o sobě není přímým důkazem zvýšení baroreflexní citlivosti (BRS).</p>
          <p>• RMSSD a LF/HF nejsou samostatnými ukazateli rezonanční frekvence; při pomalém dýchání se respirační složka přesouvá do LF pásma.</p>
          <p>• Výsledek ovlivňuje kvalita RR dat, délka epochy, dechový objem, pořadí epoch, poloha těla, stres a únava — kandidátní hodnotu ověřte opakovaným měřením.</p>
        </CardContent>
      </Card>
    </div>
  );
}