import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Copy,
  Play,
  Plus,
  Save,
  Shuffle,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import type { EpochConfig, ProtocolConfig } from "@/lib/domain/types";
import {
  computeCyclePlan,
  computeProtocolTotalDurationSeconds,
  formatDurationCs,
  validateProtocolConfig,
} from "@/lib/domain/pacer";
import { deleteProtocol, loadProtocols, upsertProtocol } from "@/lib/storage/store";
import { toast } from "sonner";

export const Route = createFileRoute("/protocols")({
  head: () => ({
    meta: [
      { title: "Editor protokolu | Rezonance HRV" },
      {
        name: "description",
        content:
          "Sestavení vlastního testovacího protokolu: libovolné dechové frekvence, individuální délky epoch, adaptace, analýza a poměr nádech/výdech.",
      },
      { property: "og:title", content: "Editor protokolu | Rezonance HRV" },
      {
        property: "og:description",
        content: "Vlastní konfigurace dechových frekvencí a délek měření pro stanovení rezonanční frekvence.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ProtocolsPage,
});

function createBlankProtocol(): ProtocolConfig {
  const now = new Date().toISOString();
  return {
    id: `proto-${Date.now()}`,
    name: "Nový testovací protokol",
    description: "",
    createdAt: now,
    updatedAt: now,
    defaultInhaleRatio: 40,
    defaultExhaleRatio: 60,
    defaultRecoveryDuration: 120,
    orderMode: "manual",
    epochs: [],
  };
}

function ProtocolsPage() {
  const navigate = useNavigate();
  const [protocols, setProtocols] = useState<ProtocolConfig[]>([]);
  const [draft, setDraft] = useState<ProtocolConfig>(createBlankProtocol);
  const [quickListInput, setQuickListInput] = useState("");
  const [singleFreqInput, setSingleFreqInput] = useState("4.25");
  const [durationUnit, setDurationUnit] = useState<"sec" | "min">("sec");

  useEffect(() => {
    const loaded = loadProtocols();
    setProtocols(loaded);
    if (loaded[0]) {
      setDraft(structuredClone(loaded[0]));
    }
  }, []);

  const validation = validateProtocolConfig(draft);
  const totalSeconds = computeProtocolTotalDurationSeconds(draft);

  const reindexEpochs = (epochs: EpochConfig[]): EpochConfig[] =>
    epochs.map((ep, i) => ({ ...ep, sequenceNumber: i + 1 }));

  const addFrequencies = (freqs: number[]) => {
    const validFreqs = freqs.filter((f) => Number.isFinite(f) && f > 0);
    if (validFreqs.length === 0) {
      toast.error("Zadejte platné kladné hodnoty frekvence (např. 4.25 nebo 3.83).");
      return;
    }
    const added: EpochConfig[] = validFreqs.map((bpm, idx) => ({
      id: `ep-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      sequenceNumber: draft.epochs.length + idx + 1,
      breathingRateBpm: bpm,
      totalDurationSeconds: 240,
      adaptationDurationSeconds: 60,
      inhaleRatio: draft.defaultInhaleRatio,
      exhaleRatio: draft.defaultExhaleRatio,
      holdAfterInhaleSeconds: 0,
      holdAfterExhaleSeconds: 0,
      recoveryAfterSeconds: draft.defaultRecoveryDuration,
    }));
    setDraft((prev) => ({
      ...prev,
      epochs: reindexEpochs([...prev.epochs, ...added]),
    }));
  };

  const handleQuickAdd = () => {
    const parsed = quickListInput
      .split(/[,;\s]+/)
      .map((s) => Number(s.trim().replace(",", ".")))
      .filter((n) => Number.isFinite(n) && n > 0);
    addFrequencies(parsed);
    setQuickListInput("");
  };

  const updateEpoch = (id: string, patch: Partial<EpochConfig>) => {
    setDraft((prev) => ({
      ...prev,
      epochs: prev.epochs.map((ep) => (ep.id === id ? { ...ep, ...patch } : ep)),
    }));
  };

  const applyCommonDurations = (totalSec: number, adaptSec: number, recSec: number) => {
    setDraft((prev) => ({
      ...prev,
      defaultRecoveryDuration: recSec,
      epochs: prev.epochs.map((ep) => ({
        ...ep,
        totalDurationSeconds: totalSec,
        adaptationDurationSeconds: adaptSec,
        recoveryAfterSeconds: recSec,
      })),
    }));
    toast.success("Společné délky byly použity na všechny epochy.");
  };

  const moveEpoch = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= draft.epochs.length) return;
    const copy = [...draft.epochs];
    const tmp = copy[index]!;
    copy[index] = copy[target]!;
    copy[target] = tmp;
    setDraft((prev) => ({ ...prev, epochs: reindexEpochs(copy) }));
  };

  const duplicateEpoch = (ep: EpochConfig) => {
    const copy: EpochConfig = {
      ...ep,
      id: `ep-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    };
    setDraft((prev) => ({ ...prev, epochs: reindexEpochs([...prev.epochs, copy]) }));
  };

  const removeEpoch = (id: string) => {
    setDraft((prev) => ({
      ...prev,
      epochs: reindexEpochs(prev.epochs.filter((e) => e.id !== id)),
    }));
  };

  const shuffleEpochs = () => {
    const copy = [...draft.epochs];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = copy[i]!;
      copy[i] = copy[j]!;
      copy[j] = tmp;
    }
    setDraft((prev) => ({
      ...prev,
      orderMode: "randomized",
      epochs: reindexEpochs(copy),
    }));
  };

  const handleSave = (): boolean => {
    if (validation.errors.length > 0) {
      toast.error(validation.errors[0]);
      return false;
    }
    const saved: ProtocolConfig = {
      ...draft,
      updatedAt: new Date().toISOString(),
    };
    const next = upsertProtocol(saved);
    setProtocols(next);
    setDraft(saved);
    toast.success(`Protokol „${saved.name}“ byl uložen.`);
    return true;
  };

  const handleDuplicateProtocol = (proto: ProtocolConfig) => {
    const now = new Date().toISOString();
    const copy: ProtocolConfig = {
      ...structuredClone(proto),
      id: `proto-${Date.now()}`,
      name: `${proto.name} (kopie)`,
      createdAt: now,
      updatedAt: now,
    };
    setDraft(copy);
  };

  const handleDeleteProtocol = (id: string) => {
    const next = deleteProtocol(id);
    setProtocols(next);
    if (draft.id === id) {
      setDraft(next[0] ? structuredClone(next[0]) : createBlankProtocol());
    }
    toast.success("Protokol odstraněn.");
  };

  const toDisplayDur = (sec: number) =>
    durationUnit === "min" ? Number((sec / 60).toFixed(2)) : sec;
  const fromDisplayDur = (val: number) =>
    Math.max(0, Math.round(durationUnit === "min" ? val * 60 : val));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-border pb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Editor testovacího protokolu</h1>
          <p className="text-sm text-muted-foreground">
            Nastavte libovolné dechové frekvence (včetně hodnot pod 4,5 BPM), individuální délky
            adaptace i analýzy a poměr nádechu a výdechu.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setDraft(createBlankProtocol())}>
            <Plus className="h-4 w-4" />
            Nový protokol
          </Button>
          <Button onClick={handleSave}>
            <Save className="h-4 w-4" />
            Uložit protokol
          </Button>
          <Button
            variant="secondary"
            disabled={validation.errors.length > 0 || draft.epochs.length === 0}
            onClick={() => {
              if (handleSave()) {
                void navigate({ to: "/measure", search: { protocolId: draft.id } });
              }
            }}
          >
            <Play className="h-4 w-4" />
            Spustit test
          </Button>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
        <aside className="space-y-3">
          <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">
            Uložené protokoly ({protocols.length})
          </h2>
          <div className="space-y-2">
            {protocols.map((p) => (
              <div
                key={p.id}
                className={`rounded-lg border p-3 text-sm transition-colors ${
                  draft.id === p.id ? "border-primary bg-accent/40" : "border-border bg-card"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setDraft(structuredClone(p))}
                  className="w-full text-left"
                >
                  <div className="font-medium text-foreground">{p.name}</div>
                  <div className="mt-0.5 font-mono text-xs text-muted-foreground">
                    {p.epochs.length} epoch · {formatDurationCs(computeProtocolTotalDurationSeconds(p))}
                  </div>
                </button>
                <div className="mt-2 flex gap-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-xs"
                    onClick={() => handleDuplicateProtocol(p)}
                  >
                    <Copy className="h-3 w-3" />
                    Kopie
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-xs text-destructive"
                    onClick={() => handleDeleteProtocol(p.id)}
                  >
                    <Trash2 className="h-3 w-3" />
                    Smazat
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </aside>

        <div className="space-y-5">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Základní parametry protokolu</CardTitle>
              <CardDescription>
                Při spuštění testu se vytvoří neměnná kopie protokolu — pozdější úpravy neovlivní
                již naměřené relace.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="proto-name">Název protokolu</Label>
                <Input
                  id="proto-name"
                  value={draft.name}
                  onChange={(e) => setDraft((p) => ({ ...p, name: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="def-in">Výchozí poměr nádech : výdech (%)</Label>
                <div className="flex items-center gap-2">
                  <Input
                    id="def-in"
                    type="number"
                    min={15}
                    max={80}
                    value={draft.defaultInhaleRatio}
                    onChange={(e) => {
                      const val = Math.max(15, Math.min(80, Number(e.target.value) || 40));
                      setDraft((p) => ({
                        ...p,
                        defaultInhaleRatio: val,
                        defaultExhaleRatio: 100 - val,
                      }));
                    }}
                  />
                  <span className="text-muted-foreground">:</span>
                  <Input
                    type="number"
                    min={20}
                    max={85}
                    value={draft.defaultExhaleRatio}
                    onChange={(e) => {
                      const val = Math.max(20, Math.min(85, Number(e.target.value) || 60));
                      setDraft((p) => ({
                        ...p,
                        defaultExhaleRatio: val,
                        defaultInhaleRatio: 100 - val,
                      }));
                    }}
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="def-rec">Výchozí přestávka mezi epochami (s)</Label>
                <Input
                  id="def-rec"
                  type="number"
                  min={0}
                  max={600}
                  value={draft.defaultRecoveryDuration}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      defaultRecoveryDuration: Math.max(0, Number(e.target.value) || 0),
                    }))
                  }
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base">
                    Dechové frekvence a epochy ({draft.epochs.length})
                  </CardTitle>
                  <CardDescription>
                    Celková délka testu včetně přestávek:{" "}
                    <strong className="font-mono text-foreground">
                      {formatDurationCs(totalSeconds)}
                    </strong>
                  </CardDescription>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    size="sm"
                    variant={durationUnit === "sec" ? "secondary" : "ghost"}
                    onClick={() => setDurationUnit("sec")}
                  >
                    Sekundy
                  </Button>
                  <Button
                    size="sm"
                    variant={durationUnit === "min" ? "secondary" : "ghost"}
                    onClick={() => setDurationUnit("min")}
                  >
                    Minuty
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={shuffleEpochs}
                    disabled={draft.epochs.length < 2}
                  >
                    <Shuffle className="h-3.5 w-3.5" />
                    Promíchat
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex gap-2">
                  <Input
                    aria-label="Jednotlivá frekvence BPM"
                    placeholder="např. 3.83"
                    value={singleFreqInput}
                    onChange={(e) => setSingleFreqInput(e.target.value)}
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => addFrequencies([Number(singleFreqInput.replace(",", "."))])}
                  >
                    <Plus className="h-4 w-4" />
                    Přidat BPM
                  </Button>
                </div>
                <div className="flex gap-2">
                  <Input
                    aria-label="Rychlé zadání seznamu frekvencí"
                    placeholder="Seznam čárkou: 5.0, 4.5, 4.25, 3.75"
                    value={quickListInput}
                    onChange={(e) => setQuickListInput(e.target.value)}
                  />
                  <Button type="button" variant="outline" onClick={handleQuickAdd}>
                    Přidat seznam
                  </Button>
                </div>
              </div>

              {draft.epochs.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 rounded-md bg-muted/50 px-3 py-2 text-xs">
                  <span className="text-muted-foreground">Společná délka pro všechny epochy:</span>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs"
                    onClick={() => applyCommonDurations(180, 30, draft.defaultRecoveryDuration)}
                  >
                    3 min (30 s adapt.)
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs"
                    onClick={() => applyCommonDurations(240, 60, draft.defaultRecoveryDuration)}
                  >
                    4 min (60 s adapt.)
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs"
                    onClick={() => applyCommonDurations(300, 60, draft.defaultRecoveryDuration)}
                  >
                    5 min (60 s adapt.)
                  </Button>
                </div>
              )}

              {draft.epochs.length === 0 ? (
                <div className="rounded-md border border-dashed border-border py-8 text-center text-sm text-muted-foreground">
                  Přidejte alespoň jednu dechovou frekvenci výše.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {draft.epochs.map((ep, idx) => {
                    const analysisSec = Math.max(0, ep.totalDurationSeconds - ep.adaptationDurationSeconds);
                    let cycleSummary = "";
                    try {
                      const plan = computeCyclePlan(
                        ep.breathingRateBpm,
                        ep.inhaleRatio,
                        ep.exhaleRatio,
                        ep.holdAfterInhaleSeconds,
                        ep.holdAfterExhaleSeconds,
                      );
                      cycleSummary = `cyklus ${plan.cycleDurationSeconds.toFixed(1)} s (nádech ${plan.inhaleDurationSeconds.toFixed(1)} s / výdech ${plan.exhaleDurationSeconds.toFixed(1)} s)`;
                    } catch {
                      cycleSummary = "neplatná konfigurace fází";
                    }

                    return (
                      <div key={ep.id} className="rounded-lg border border-border bg-background p-3 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Badge variant="outline" className="font-mono">
                              #{idx + 1}
                            </Badge>
                            <span className="text-xs text-muted-foreground">{cycleSummary}</span>
                          </div>
                          <div className="flex items-center gap-1">
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7"
                              disabled={idx === 0}
                              onClick={() => moveEpoch(idx, -1)}
                              aria-label="Posunout nahoru"
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7"
                              disabled={idx === draft.epochs.length - 1}
                              onClick={() => moveEpoch(idx, 1)}
                              aria-label="Posunout dolů"
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7"
                              onClick={() => duplicateEpoch(ep)}
                              aria-label="Duplikovat epochu"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7 text-destructive"
                              onClick={() => removeEpoch(ep.id)}
                              aria-label="Odebrat epochu"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                          <div>
                            <Label className="text-[11px]">Frekvence (BPM)</Label>
                            <Input
                              type="number"
                              step={0.05}
                              min={2}
                              max={20}
                              value={ep.breathingRateBpm}
                              onChange={(e) =>
                                updateEpoch(ep.id, {
                                  breathingRateBpm: Number(e.target.value) || 0,
                                })
                              }
                            />
                          </div>
                          <div>
                            <Label className="text-[11px]">
                              Celkem ({durationUnit === "min" ? "min" : "s"})
                            </Label>
                            <Input
                              type="number"
                              step={durationUnit === "min" ? 0.5 : 10}
                              min={0}
                              value={toDisplayDur(ep.totalDurationSeconds)}
                              onChange={(e) =>
                                updateEpoch(ep.id, {
                                  totalDurationSeconds: fromDisplayDur(Number(e.target.value) || 0),
                                })
                              }
                            />
                          </div>
                          <div>
                            <Label className="text-[11px]">
                              Adaptace ({durationUnit === "min" ? "min" : "s"})
                            </Label>
                            <Input
                              type="number"
                              step={durationUnit === "min" ? 0.25 : 10}
                              min={0}
                              value={toDisplayDur(ep.adaptationDurationSeconds)}
                              onChange={(e) =>
                                updateEpoch(ep.id, {
                                  adaptationDurationSeconds: fromDisplayDur(
                                    Number(e.target.value) || 0,
                                  ),
                                })
                              }
                            />
                          </div>
                          <div>
                            <Label className="text-[11px]">Analýza (výpočet)</Label>
                            <div className="h-9 flex items-center rounded-md bg-muted px-2.5 font-mono text-xs tabular-nums">
                              {formatDurationCs(analysisSec)}
                            </div>
                          </div>
                          <div>
                            <Label className="text-[11px]">Nádech % / Výdech %</Label>
                            <div className="flex gap-1">
                              <Input
                                type="number"
                                min={15}
                                max={80}
                                value={ep.inhaleRatio}
                                onChange={(e) => {
                                  const v = Math.max(15, Math.min(80, Number(e.target.value) || 40));
                                  updateEpoch(ep.id, { inhaleRatio: v, exhaleRatio: 100 - v });
                                }}
                              />
                              <Input
                                type="number"
                                min={20}
                                max={85}
                                value={ep.exhaleRatio}
                                onChange={(e) => {
                                  const v = Math.max(20, Math.min(85, Number(e.target.value) || 60));
                                  updateEpoch(ep.id, { exhaleRatio: v, inhaleRatio: 100 - v });
                                }}
                              />
                            </div>
                          </div>
                          <div>
                            <Label className="text-[11px]">Přestávka po (s)</Label>
                            <Input
                              type="number"
                              min={0}
                              max={600}
                              value={ep.recoveryAfterSeconds}
                              onChange={(e) =>
                                updateEpoch(ep.id, {
                                  recoveryAfterSeconds: Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                          <div>
                            <Label className="text-[11px] text-muted-foreground">
                              Zádrž po nádechu (s)
                            </Label>
                            <Input
                              type="number"
                              step={0.5}
                              min={0}
                              max={10}
                              value={ep.holdAfterInhaleSeconds}
                              onChange={(e) =>
                                updateEpoch(ep.id, {
                                  holdAfterInhaleSeconds: Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                            />
                          </div>
                          <div>
                            <Label className="text-[11px] text-muted-foreground">
                              Zádrž po výdechu (s)
                            </Label>
                            <Input
                              type="number"
                              step={0.5}
                              min={0}
                              max={10}
                              value={ep.holdAfterExhaleSeconds}
                              onChange={(e) =>
                                updateEpoch(ep.id, {
                                  holdAfterExhaleSeconds: Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {validation.errors.length > 0 && (
                <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive space-y-1">
                  {validation.errors.map((err, i) => (
                    <div key={i}>• {err}</div>
                  ))}
                </div>
              )}

              {validation.warnings.length > 0 && (
                <div className="rounded-md border border-signal-warn/40 bg-signal-simulated/40 p-3 text-xs text-signal-simulated-foreground space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Metodická upozornění
                  </div>
                  {validation.warnings.map((w, i) => (
                    <div key={i}>• {w}</div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}