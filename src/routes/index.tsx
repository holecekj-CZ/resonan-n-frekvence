import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Activity, AlertTriangle, ArrowRight, Bluetooth, Play, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatConnectionStateCs, useDevice } from "@/lib/device/DeviceContext";
import {
  loadActiveSessionCheckpoint,
  loadProtocols,
  loadSessions,
  saveActiveSessionCheckpoint,
  saveSession,
} from "@/lib/storage/store";
import type { ProtocolConfig, SessionRecord } from "@/lib/domain/types";
import { computeProtocolTotalDurationSeconds, formatDurationCs } from "@/lib/domain/pacer";
import { evaluateSessionResonance } from "@/lib/analysis/resonance";
import { toast } from "sonner";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Přehled | Rezonance HRV" },
      {
        name: "description",
        content:
          "Přehled stavu Polar H10, poslední kandidátní rezonanční frekvence, protokolů a historie měření HRV.",
      },
      { property: "og:title", content: "Přehled | Rezonance HRV" },
      {
        property: "og:description",
        content: "Stanovení kandidátní individuální rezonanční frekvence dýchání z RR intervalů.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  const { connectionState, deviceName, currentHrBpm, streamQualityPercent, isSimulated } =
    useDevice();
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [protocols, setProtocols] = useState<ProtocolConfig[]>([]);
  const [checkpoint, setCheckpoint] = useState<SessionRecord | null>(null);

  useEffect(() => {
    setSessions(loadSessions());
    setProtocols(loadProtocols());
    setCheckpoint(loadActiveSessionCheckpoint());
  }, []);

  const latestSession = sessions[0] ?? null;
  const latestEval = latestSession?.evaluation ?? null;

  const handleRecoverCheckpoint = () => {
    if (!checkpoint) return;
    const { updatedRR, artifactEvents, evaluation } = evaluateSessionResonance(checkpoint);
    const recovered: SessionRecord = {
      ...checkpoint,
      status: "interrupted",
      rrIntervals: updatedRR,
      artifactEvents,
      evaluation,
    };
    saveSession(recovered);
    saveActiveSessionCheckpoint(null);
    setCheckpoint(null);
    setSessions(loadSessions());
    toast.success("Přerušená relace byla bezpečně uložena a vyhodnocena.");
  };

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between border-b border-border pb-5">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-primary">
            HRV Resonance Assessment
          </p>
          <h1 className="mt-1 text-2xl sm:text-3xl font-semibold tracking-tight text-foreground">
            Stanovení individuální rezonanční frekvence
          </h1>
          <p className="mt-1 text-sm text-muted-foreground max-w-2xl">
            Měření RR intervalů z Polar H10, vlastní dechové protokoly a vícekriteriální analýza
            kardiovaskulární odpovědi.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild size="lg">
            <Link to="/measure">
              <Play className="h-4 w-4" />
              Nový test
            </Link>
          </Button>
          <Button asChild variant="outline" size="lg">
            <Link to="/protocols">
              <SlidersHorizontal className="h-4 w-4" />
              Editor protokolu
            </Link>
          </Button>
        </div>
      </section>

      {checkpoint && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-signal-warn/50 bg-signal-simulated/40 p-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-signal-warn shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-foreground">
                Nalezena nedokončená relace z{" "}
                {new Date(checkpoint.dateTimeIso).toLocaleString("cs-CZ")}
              </p>
              <p className="text-xs text-muted-foreground">
                Zaznamenáno {checkpoint.rrIntervals.length} surových RR intervalů. Můžete ji uložit a
                vyhodnotit bez ztráty dat.
              </p>
            </div>
          </div>
          <div className="flex gap-2">
            <Button size="sm" onClick={handleRecoverCheckpoint}>
              Uložit a vyhodnotit
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                saveActiveSessionCheckpoint(null);
                setCheckpoint(null);
              }}
            >
              Zahodit
            </Button>
          </div>
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Stav senzoru Polar H10</CardDescription>
            <CardTitle className="flex items-center justify-between text-lg">
              <span>{formatConnectionStateCs(connectionState)}</span>
              <Bluetooth className="h-4 w-4 text-primary" />
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="text-xs text-muted-foreground">
              {deviceName ?? "Žádné aktivní zařízení"}
            </div>
            <div className="flex items-baseline justify-between border-t border-border pt-2">
              <span className="text-xs text-muted-foreground">Aktuální HR</span>
              <span className="font-mono text-xl font-semibold tabular-nums">
                {currentHrBpm !== null ? `${currentHrBpm} BPM` : "—"}
              </span>
            </div>
            <div className="flex items-baseline justify-between">
              <span className="text-xs text-muted-foreground">Kvalita RR streamu</span>
              <span className="font-mono text-sm font-medium tabular-nums">
                {connectionState === "streaming" ? `${streamQualityPercent} %` : "—"}
              </span>
            </div>
            <Button asChild variant="secondary" size="sm" className="w-full">
              <Link to="/device">
                {connectionState === "streaming" ? "Správa zařízení" : "Připojit Polar H10 / Simulátor"}
              </Link>
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Poslední kandidátní rezonanční frekvence</CardDescription>
            <CardTitle className="flex items-baseline justify-between">
              <span className="font-mono text-3xl tabular-nums text-primary">
                {latestEval?.candidateFrequencyBpm !== null && latestEval?.candidateFrequencyBpm !== undefined
                  ? `${latestEval.candidateFrequencyBpm.toFixed(2)} BPM`
                  : "—"}
              </span>
              {latestSession?.isSimulated && (
                <Badge className="bg-signal-simulated text-signal-simulated-foreground hover:bg-signal-simulated">
                  Simulace
                </Badge>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <p className="text-xs text-muted-foreground">
              {latestSession
                ? `Měřeno ${new Date(latestSession.dateTimeIso).toLocaleString("cs-CZ")}`
                : "Zatím nebyl proveden žádný test."}
            </p>
            {latestEval && (
              <p className="text-xs text-muted-foreground">
                Spolehlivost odhadu:{" "}
                <span className="font-medium text-foreground">
                  {latestEval.confidence === "high"
                    ? "Vysoká"
                    : latestEval.confidence === "medium"
                      ? "Střední"
                      : latestEval.confidence === "low"
                        ? "Nízká"
                        : "Nedostatečná data"}
                </span>
                {latestEval.uncertaintyBpm !== null && ` (±${latestEval.uncertaintyBpm.toFixed(2)} BPM)`}
              </p>
            )}
            {latestSession && (
              <Button asChild variant="outline" size="sm" className="w-full mt-2">
                <Link to="/results/$sessionId" params={{ sessionId: latestSession.id }}>
                  Zobrazit detail výsledku
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Uložené protokoly</CardDescription>
            <CardTitle className="flex items-center justify-between text-lg">
              <span className="font-mono tabular-nums">{protocols.length}</span>
              <Activity className="h-4 w-4 text-primary" />
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {protocols.slice(0, 2).map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between rounded-md border border-border px-2.5 py-1.5 text-xs"
              >
                <span className="font-medium truncate pr-2">{p.name}</span>
                <span className="font-mono text-muted-foreground shrink-0">
                  {p.epochs.length} ep. · {formatDurationCs(computeProtocolTotalDurationSeconds(p))}
                </span>
              </div>
            ))}
            <Button asChild variant="ghost" size="sm" className="w-full">
              <Link to="/protocols">Spravovat protokoly</Link>
            </Button>
          </CardContent>
        </Card>
      </div>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Poslední měření</h2>
          <Link to="/history" className="text-sm font-medium text-primary hover:underline">
            Celá historie ({sessions.length})
          </Link>
        </div>

        {sessions.length === 0 ? (
          <Card>
            <CardContent className="py-8 text-center text-sm text-muted-foreground">
              Zatím nemáte žádná uložená měření. Připojte Polar H10 (nebo spusťte simulátor RR
              streamu) a zahajte první test.
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-3">
            {sessions.slice(0, 5).map((s) => (
              <Link
                key={s.id}
                to="/results/$sessionId"
                params={{ sessionId: s.id }}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-border bg-card p-4 hover:border-primary/50 transition-colors"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-foreground">{s.protocolSnapshot.name}</span>
                    <Badge variant={s.status === "completed" ? "secondary" : "destructive"}>
                      {s.status === "completed" ? "Dokončeno" : "Přerušeno"}
                    </Badge>
                    {s.isSimulated && (
                      <Badge className="bg-signal-simulated text-signal-simulated-foreground hover:bg-signal-simulated">
                        Simulovaná data
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {new Date(s.dateTimeIso).toLocaleString("cs-CZ")} · {s.epochs.length} epoch ·{" "}
                    {s.rrIntervals.length} RR intervalů · {s.deviceName}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <div className="font-mono text-lg font-semibold tabular-nums text-primary">
                      {s.evaluation?.candidateFrequencyBpm !== null &&
                      s.evaluation?.candidateFrequencyBpm !== undefined
                        ? `${s.evaluation.candidateFrequencyBpm.toFixed(2)} BPM`
                        : "Neurčeno"}
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      Kandidátní RF
                    </div>
                  </div>
                  <ArrowRight className="h-4 w-4 text-muted-foreground" />
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>

      <footer className="rounded-lg border border-border bg-muted/40 p-4 text-xs text-muted-foreground space-y-1">
        <p className="font-medium text-foreground">Metodické vymezení</p>
        <p>
          Výsledek je vždy interpretován jako{" "}
          <strong>
            „Kandidátní individuální rezonanční frekvence odhadnutá z HR/RR/HRV odpovědi“
          </strong>
          . Polar H10 neposkytuje kontinuální krevní tlak — aplikace proto neměří přímo
          baroreflexní citlivost (BRS). Bez respiračního senzoru jsou dechové fáze odvozeny z paceru.
        </p>
      </footer>
    </div>
  );
}
