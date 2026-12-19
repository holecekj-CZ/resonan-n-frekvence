import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowRight, Download, FileJson, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { deleteSession, loadSessions } from "@/lib/storage/store";
import { downloadSessionCsv, downloadSessionJson } from "@/lib/storage/export";
import type { SessionRecord } from "@/lib/domain/types";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from "recharts";
import { toast } from "sonner";
import { UnfinishedSessionBanner } from "@/components/UnfinishedSessionBanner";

export const Route = createFileRoute("/history")({
  head: () => ({
    meta: [
      { title: "Historie měření | Rezonance HRV" },
      {
        name: "description",
        content:
          "Přehled a porovnání předchozích testů rezonanční frekvence v čase, trend HRV parametrů a export dat CSV/JSON.",
      },
      { property: "og:title", content: "Historie měření | Rezonance HRV" },
      {
        property: "og:description",
        content: "Sledování kandidátní rezonanční frekvence mezi testovacími dny a export surových dat.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: HistoryPage,
});

function HistoryPage() {
  const [sessions, setSessions] = useState<SessionRecord[]>([]);

  useEffect(() => {
    setSessions(loadSessions());
  }, []);

  const handleDelete = (id: string) => {
    if (!window.confirm("Opravdu chcete trvale odstranit tento záznam včetně surových RR dat?")) {
      return;
    }
    setSessions(deleteSession(id));
    toast.success("Relace byla odstraněna.");
  };

  const trendData = [...sessions]
    .reverse()
    .filter((s) => s.evaluation?.candidateFrequencyBpm !== null && s.evaluation?.candidateFrequencyBpm !== undefined)
    .map((s) => {
      const bestEp = s.evaluation?.epochResults.find(
        (e) => e.epochId === s.evaluation?.candidateEpochId,
      );
      return {
        date: new Date(s.dateTimeIso).toLocaleDateString("cs-CZ"),
        rfBpm: Number(s.evaluation!.candidateFrequencyBpm!.toFixed(2)),
        ampHr: bestEp ? Number(bestEp.oscillation.medianPeakToTroughHR.toFixed(1)) : 0,
        rmssd: bestEp ? Number(bestEp.timeDomain.rmssd.toFixed(1)) : 0,
      };
    });

  return (
    <div className="space-y-6">
      <div className="border-b border-border pb-4">
        <h1 className="text-2xl font-semibold tracking-tight">Historie a porovnání testů</h1>
        <p className="text-sm text-muted-foreground">
          Kandidátní rezonanční frekvenci ověřujte opakovaným měřením v různých dnech. Kompletní
          surová data lze exportovat do CSV i JSON.
        </p>
      </div>

      <UnfinishedSessionBanner onSaved={() => setSessions(loadSessions())} />

      {trendData.length >= 2 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Trend kandidátní rezonanční frekvence v čase</CardTitle>
            <CardDescription>
              Srovnání odhadnuté frekvence (BPM) a mediánu amplitudy oscilací HR (BPM) mezi měřeními.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trendData} margin={{ top: 8, right: 16, bottom: 8, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis
                    yAxisId="left"
                    domain={["auto", "auto"]}
                    tick={{ fontSize: 11 }}
                    label={{ value: "RF (BPM)", angle: -90, position: "insideLeft", fontSize: 11 }}
                  />
                  <YAxis
                    yAxisId="right"
                    orientation="right"
                    domain={["auto", "auto"]}
                    tick={{ fontSize: 11 }}
                    label={{ value: "Amplituda HR (BPM)", angle: 90, position: "insideRight", fontSize: 11 }}
                  />
                  <Tooltip />
                  <Legend />
                  <Line
                    yAxisId="left"
                    type="monotone"
                    dataKey="rfBpm"
                    name="Kandidátní RF (BPM)"
                    stroke="var(--chart-1)"
                    strokeWidth={2}
                  />
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="ampHr"
                    name="Amplituda HR (BPM)"
                    stroke="var(--chart-2)"
                    strokeWidth={2}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      )}

      {sessions.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Zatím nejsou uložena žádná měření.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {sessions.map((s) => {
            const best = s.evaluation?.epochResults.find(
              (e) => e.epochId === s.evaluation?.candidateEpochId,
            );
            return (
              <Card key={s.id}>
                <CardContent className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        to="/results/$sessionId"
                        params={{ sessionId: s.id }}
                        className="font-semibold text-foreground hover:text-primary"
                      >
                        {s.protocolSnapshot.name}
                      </Link>
                      <Badge variant={s.status === "completed" ? "secondary" : "destructive"}>
                        {s.status === "completed" ? "Dokončeno" : "Přerušeno"}
                      </Badge>
                      {s.isSimulated && (
                        <Badge className="bg-signal-simulated text-signal-simulated-foreground hover:bg-signal-simulated">
                          Simulace
                        </Badge>
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {new Date(s.dateTimeIso).toLocaleString("cs-CZ")} · {s.deviceName} ·{" "}
                      {s.epochs.length} epoch · {s.rrIntervals.length} RR intervalů
                    </div>
                    {best && (
                      <div className="flex flex-wrap gap-3 pt-1 font-mono text-xs text-muted-foreground tabular-nums">
                        <span>RF: {best.breathingRateBpm.toFixed(2)} BPM</span>
                        <span>Amp HR: {best.oscillation.medianPeakToTroughHR.toFixed(1)} BPM</span>
                        <span>LF: {best.spectral.lfPowerMs2.toFixed(0)} ms²</span>
                        <span>SDNN: {best.timeDomain.sdnn.toFixed(1)} ms</span>
                        <span>RMSSD: {best.timeDomain.rmssd.toFixed(1)} ms</span>
                        <span>Kvalita: {best.quality.qualityScore} %</span>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button size="sm" variant="outline" onClick={() => downloadSessionCsv(s)}>
                      <Download className="h-3.5 w-3.5" />
                      CSV
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => downloadSessionJson(s)}>
                      <FileJson className="h-3.5 w-3.5" />
                      JSON
                    </Button>
                    <Button asChild size="sm">
                      <Link to="/results/$sessionId" params={{ sessionId: s.id }}>
                        Výsledky
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="text-destructive"
                      onClick={() => handleDelete(s.id)}
                      aria-label="Odstranit relaci"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}