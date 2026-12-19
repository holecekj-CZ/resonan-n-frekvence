import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Note, PressRow, RowGroup, ValueRow } from "@/components/app/Rows";
import { Column, SectionTitle } from "@/components/app/Screen";
import { Strip } from "@/components/app/Strip";
import { BarChart, TrendChart } from "@/components/charts";
import { HeaderActions, SegmentedControl } from "@/components/native";
import { Button } from "@/components/ui/Button";
import { Text } from "@/components/ui/Text";
import { useToast } from "@/components/ui/Toast";
import { evaluateSessionResonance } from "@/lib/analysis/resonance";
import { ANALYSIS_VERSION, type SessionRecord } from "@/lib/domain/types";
import { confidenceLabelCs, cz, formatDateTimeCs } from "@/lib/format";
import { buildSessionCsvExport, buildSessionJsonExport, exportFileName } from "@/lib/storage/export";
import { shareTextFile } from "@/lib/storage/share";
import { loadSession, saveSession } from "@/lib/storage/store";
import { space, useSignalColors } from "@/lib/theme";

type Metric = "score" | "amp" | "lf";

const METRICS: Record<Metric, { label: string; unit: string; digits: number }> = {
  score: { label: "Skóre", unit: "b.", digits: 1 },
  amp: { label: "Amplituda tepu", unit: "tepů/min", digits: 1 },
  lf: { label: "LF výkon", unit: "ms²", digits: 0 },
};

export default function ResultsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const signal = useSignalColors();
  const [state, setState] = useState<"loading" | "missing" | "ready">("loading");
  const [session, setSession] = useState<SessionRecord | null>(null);
  const [selectedEpochId, setSelectedEpochId] = useState("");
  const [metric, setMetric] = useState<Metric>("score");
  const [artifactsOpen, setArtifactsOpen] = useState(false);

  const load = useCallback(async () => {
    setState("loading");
    let loaded = await loadSession(id);
    if (!loaded) {
      setState("missing");
      return;
    }
    // A result computed by an older method is recomputed from the untouched raw RR data.
    if (loaded.evaluation && loaded.evaluation.analysisVersion !== ANALYSIS_VERSION) {
      const { updatedRR, artifactEvents, evaluation } = evaluateSessionResonance(loaded);
      loaded = { ...loaded, rrIntervals: updatedRR, artifactEvents, evaluation };
      await saveSession(loaded);
      toast.show({ message: "Výsledek přepočítán novější metodou" });
    }
    setSession(loaded);
    setSelectedEpochId(loaded.evaluation?.candidateEpochId ?? loaded.epochs[0]?.id ?? "");
    setState("ready");
  }, [id, toast]);

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const evaluation = session?.evaluation ?? null;
  const results = useMemo(
    () => [...(evaluation?.epochResults ?? [])].sort((a, b) => b.breathingRateBpm - a.breathingRateBpm),
    [evaluation],
  );
  const selectedEpoch = session?.epochs.find((e) => e.id === selectedEpochId) ?? session?.epochs[0] ?? null;
  const selectedResult = results.find((r) => r.epochId === selectedEpoch?.id) ?? null;

  const epochRR = useMemo(() => {
    if (!session || !selectedEpoch) return [];
    return session.rrIntervals.filter((r) => r.epochId === selectedEpoch.id).sort((a, b) => a.sequenceNumber - b.sequenceNumber);
  }, [selectedEpoch, session]);

  const share = async (kind: "csv" | "json") => {
    if (!session) return;
    try {
      const ok = await shareTextFile(
        exportFileName(session, kind),
        kind === "csv" ? buildSessionCsvExport(session) : buildSessionJsonExport(session),
        kind === "csv" ? "text/csv" : "application/json",
      );
      if (!ok) toast.show({ message: "Sdílení souborů tady není dostupné" });
    } catch {
      toast.show({ message: "Export se nepodařilo vytvořit" });
    }
  };

  const toggleArtifact = async (rrId: string, currentlyArtifact: boolean) => {
    if (!session) return;
    const draft: SessionRecord = {
      ...session,
      rrIntervals: session.rrIntervals.map((r) =>
        r.id === rrId ? { ...r, manualOverride: currentlyArtifact ? ("cleared" as const) : ("flagged" as const) } : r,
      ),
    };
    const { updatedRR, artifactEvents, evaluation: next } = evaluateSessionResonance(draft);
    const saved: SessionRecord = { ...draft, rrIntervals: updatedRR, artifactEvents, evaluation: next };
    setSession(saved);
    await saveSession(saved);
    toast.show({ message: "Oprava uložena, výsledek přepočítán" });
  };

  if (state === "loading") {
    return (
      <View className="flex-1 bg-background px-margin pt-inset" accessibilityLabel="Načítám výsledek">
        <View className="h-[20px] w-2/3 rounded-control bg-muted" />
        <View className="mt-item h-[72px] w-1/2 rounded-control bg-muted" />
        <View className="mt-inset h-[156px] rounded-control bg-muted" />
        <View className="mt-inset h-[20px] rounded-control bg-muted" />
        <View className="mt-stack h-[20px] w-4/5 rounded-control bg-muted" />
      </View>
    );
  }

  if (state === "missing" || !session) {
    return (
      <View className="flex-1 items-center justify-center gap-inset bg-background px-margin">
        <Text className="text-center text-[22px] font-bold leading-[28px] text-foreground">Měření se nepodařilo načíst</Text>
        <Button onPress={() => void load()}>Zkusit znovu</Button>
        <Button variant="ghost" onPress={() => router.back()}>
          Zpět
        </Button>
      </View>
    );
  }

  const candidate = evaluation?.candidateFrequencyBpm ?? null;
  const hrTrace = epochRR.map((r) => (r.cleanedRR ? 60000 / r.cleanedRR : null));
  const adaptationShare = epochRR.length > 0 ? epochRR.filter((r) => r.phaseType === "adaptation").length / epochRR.length : 0;
  const artifacts = epochRR.filter((r) => r.artifactFlag || r.manualOverride !== null);

  const ascending = [...results].reverse();
  const metricInfo = METRICS[metric];
  const metricValue = (r: (typeof results)[number]) =>
    metric === "score" ? r.compositeScore : metric === "amp" ? r.oscillation.medianPeakToTroughHR : r.spectral.lfPowerMs2;
  const barData = ascending.map((r) => ({
    x: `${cz(r.breathingRateBpm, 2)} dechů/min`,
    y: metricValue(r),
    tick: cz(r.breathingRateBpm, 2),
  }));
  const best = ascending.reduce<(typeof results)[number] | null>((a, r) => (a === null || metricValue(r) > metricValue(a) ? r : a), null);

  const psd = (selectedResult?.spectral.psd ?? []).filter((p) => p.frequencyHz <= 0.4 && p.frequencyHz > 0);
  const psdData = psd.map((p, i) => ({
    x: `${cz(p.frequencyHz, 3)} Hz (${cz(p.frequencyHz * 60, 1)} za minutu)`,
    y: p.powerMs2Hz,
    ...(i % Math.max(1, Math.round(psd.length / 4)) === 0 ? { tick: cz(p.frequencyHz, 2) } : {}),
  }));

  return (
    <View className="flex-1 bg-background">
      <HeaderActions
        actions={[
          {
            icon: "square.and.arrow.up",
            label: "Exportovat",
            menu: [
              { label: "Export CSV", icon: "doc.text", onPress: () => void share("csv") },
              { label: "Export JSON", icon: "doc", onPress: () => void share("json") },
            ],
          },
        ]}
      />
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ paddingBottom: insets.bottom + space.group }}>
        <Column>
          <Text className="mt-stack text-[15px] leading-[20px] text-muted-foreground">
            {formatDateTimeCs(session.dateTimeIso)} · {session.protocolSnapshot.name}
            {session.status === "completed" ? "" : " · přerušeno"}
            {session.isSimulated ? " · simulovaná data" : ""}
          </Text>
          <Text className="mt-inset text-[15px] leading-[20px] text-muted-foreground">Kandidátní rezonanční frekvence</Text>
          {candidate !== null ? (
            <View className="flex-row items-baseline gap-stack" accessible accessibilityLabel={`${cz(candidate, 2)} dechů za minutu`}>
              <Text className="text-[72px] font-bold leading-[84px] text-foreground" style={{ fontVariant: ["tabular-nums"], letterSpacing: -2 }}>
                {cz(candidate, 2)}
              </Text>
              <Text className="text-[17px] leading-[22px] text-muted-foreground">dechů/min</Text>
            </View>
          ) : (
            <Text className="mt-inline text-[28px] font-bold leading-[34px] text-foreground">Nelze spolehlivě určit</Text>
          )}
          <Text className="text-[17px] leading-[22px] text-foreground">
            Spolehlivost {confidenceLabelCs(evaluation?.confidence)}
            {evaluation?.uncertaintyBpm != null ? `, ± ${cz(evaluation.uncertaintyBpm, 2)}` : ""}
            {evaluation?.runnerUpFrequencyBpm != null ? ` · druhé v pořadí ${cz(evaluation.runnerUpFrequencyBpm, 2)}` : ""}
          </Text>
        </Column>

        <View className="mt-inset">
          <Strip
            values={hrTrace}
            shadeUntil={adaptationShare}
            emptyText="Pro toto tempo nejsou žádná data."
            accessibilityLabel={`Průběh tepu při tempu ${cz(selectedEpoch?.breathingRateBpm ?? 0, 2)} dechů za minutu`}
          />
        </View>
        <Column>
          <Text className="mt-stack text-[13px] leading-[18px] text-muted-foreground">
            Tep při tempu {cz(selectedEpoch?.breathingRateBpm ?? 0, 2)} dechů/min. Šedá část je adaptace, do výpočtu se nepočítá.
          </Text>

          {evaluation && evaluation.warnings.length > 0 ? (
            <>
              <SectionTitle>Upozornění</SectionTitle>
              <View className="gap-stack">
                {evaluation.warnings.map((w, i) => (
                  <Text key={i} className="text-[17px] leading-[22px] text-foreground" style={{ color: signal.warn }}>
                    {w}
                  </Text>
                ))}
              </View>
            </>
          ) : null}

          {evaluation && evaluation.selectionReasons.length > 0 ? (
            <>
              <SectionTitle>Proč toto tempo</SectionTitle>
              <View className="gap-stack">
                {evaluation.selectionReasons.map((reason, i) => (
                  <Text key={i} className="text-[17px] leading-[22px] text-foreground">
                    {reason}
                  </Text>
                ))}
              </View>
            </>
          ) : null}

          {barData.length > 0 ? (
            <>
              <SectionTitle>Porovnání temp</SectionTitle>
              <SegmentedControl<Metric>
                options={[
                  { label: "Skóre", value: "score" },
                  { label: "Amplituda", value: "amp" },
                  { label: "LF výkon", value: "lf" },
                ]}
                value={metric}
                onChange={setMetric}
              />
              <View className="mt-item">
                <BarChart
                  data={barData}
                  unit={metricInfo.unit}
                  label={`${metricInfo.label}, nejvyšší`}
                  selectedLabel={metricInfo.label}
                  value={best ? metricValue(best) : 0}
                  period={best ? `${cz(best.breathingRateBpm, 2)} dechů/min` : ""}
                  format={(v) => cz(v, metricInfo.digits)}
                  summary={
                    best
                      ? `${metricInfo.label} je nejvyšší při ${cz(best.breathingRateBpm, 2)} dechů/min.`
                      : "Žádná hodnotitelná tempa."
                  }
                  roles={(_, i) => (ascending[i]?.epochId === evaluation?.candidateEpochId ? "emphasis" : "series")}
                  onSelect={(i) => {
                    const r = ascending[i];
                    if (r) setSelectedEpochId(r.epochId);
                  }}
                  accessibilityLabel={`${metricInfo.label} podle dechového tempa`}
                />
              </View>

              <View className="mt-inset">
                <RowGroup>
                  {results.map((r) => {
                    const isBest = r.epochId === evaluation?.candidateEpochId;
                    const isSelected = r.epochId === selectedEpoch?.id;
                    return (
                      <PressRow
                        key={r.epochId}
                        title={`${cz(r.breathingRateBpm, 2)} dechů/min${isBest ? " · kandidát" : ""}${r.quality.sufficientForConclusion ? "" : " · vyřazeno"}`}
                        detail={`Skóre ${cz(r.compositeScore, 1)}, amplituda ${cz(r.oscillation.medianPeakToTroughHR, 1)} tepů/min, kvalita ${r.quality.qualityScore} %`}
                        icon={isSelected ? "checkmark.circle.fill" : "circle"}
                        selected={isSelected}
                        onPress={() => setSelectedEpochId(r.epochId)}
                      />
                    );
                  })}
                </RowGroup>
              </View>
            </>
          ) : null}

          {selectedEpoch && selectedResult ? (
            <>
              <SectionTitle>{`Tempo ${cz(selectedEpoch.breathingRateBpm, 2)} dechů/min`}</SectionTitle>
              <RowGroup>
                <ValueRow label="Amplituda tepu (medián)" value={`${cz(selectedResult.oscillation.medianPeakToTroughHR, 1)} tepů/min`} />
                <ValueRow label="Platné dechové cykly" value={String(selectedResult.oscillation.validCycleCount)} />
                <ValueRow
                  label="Koherence s pacerem"
                  value={selectedResult.phase && selectedResult.phase.analyzedSeconds > 0 ? cz(selectedResult.phase.coherence, 2) : "—"}
                />
                <ValueRow
                  label="Fáze vůči paceru"
                  value={selectedResult.phase && selectedResult.phase.analyzedSeconds > 0 ? `${cz(selectedResult.phase.phaseDegrees, 0)}°` : "—"}
                />
                <ValueRow label="LF výkon (0,04–0,15 Hz)" value={`${cz(selectedResult.spectral.lfPowerMs2, 0)} ms²`} />
                <ValueRow label="Vrchol v LF pásmu" value={`${cz(selectedResult.spectral.dominantLfFrequencyHz, 3)} Hz`} />
                <ValueRow label="SDNN" value={`${cz(selectedResult.timeDomain.sdnn, 1)} ms`} />
                <ValueRow label="RMSSD" value={`${cz(selectedResult.timeDomain.rmssd, 1)} ms`} />
                <ValueRow label="Artefakty" value={`${cz(selectedResult.quality.artifactPercentage, 1)} %`} />
                <ValueRow label="Kvalita signálu" value={`${selectedResult.quality.qualityScore} %`} />
              </RowGroup>

              {psdData.length > 2 ? (
                <View className="mt-inset">
                  <TrendChart
                    data={psdData}
                    unit="ms²/Hz"
                    label="Výkon ve vrcholu LF"
                    value={selectedResult.spectral.dominantPeakPowerMs2Hz}
                    period={`${cz(selectedResult.spectral.dominantLfFrequencyHz, 3)} Hz`}
                    format={(v) => cz(v, 0)}
                    area
                    summary={`Spektrum do 0,4 Hz. Šířka rozlišení ${cz(selectedResult.spectral.frequencyResolutionHz, 4)} Hz, celoúsekové Hannovo okno.`}
                    accessibilityLabel="Výkonové spektrum kolísání tepu"
                  />
                </View>
              ) : null}

              <View className="mt-inset flex-row gap-stack">
                <Button
                  variant="tinted"
                  className="flex-1"
                  onPress={() =>
                    router.navigate({
                      pathname: "/measure",
                      params: { protocolId: session.protocolId, repeatBpm: String(selectedEpoch.breathingRateBpm) },
                    })
                  }
                >
                  Opakovat toto tempo
                </Button>
                <Button
                  variant="tinted"
                  className="flex-1"
                  onPress={() => router.navigate({ pathname: "/measure", params: { protocolId: session.protocolId, repeatBpm: "" } })}
                >
                  Opakovat celý test
                </Button>
              </View>

              <SectionTitle>{`Sporné stahy (${artifacts.length})`}</SectionTitle>
              {artifacts.length === 0 ? (
                <Note>V tomto tempu nebyly nalezeny žádné chybné stahy.</Note>
              ) : (
                <>
                  <RowGroup>
                    {(artifactsOpen ? artifacts.slice(0, 60) : artifacts.slice(0, 3)).map((r) => (
                      <View key={r.id} className="py-stack">
                        <Text className="text-[17px] font-semibold leading-[22px] text-foreground">
                          Stah {r.sequenceNumber}: {cz(r.rrMilliseconds, 0)} ms
                          {r.cleanedRR !== null
                            ? ` → ${r.splitCount ? `${r.splitCount}× ` : ""}${cz(r.cleanedRR, 0)} ms`
                            : " → vyřazeno"}
                        </Text>
                        <Text className="text-[15px] leading-[20px] text-muted-foreground">{r.correctionReason ?? "Bez výhrad"}</Text>
                        <Button variant="ghost" className="mt-inline self-start px-0" onPress={() => void toggleArtifact(r.id, r.artifactFlag)}>
                          {r.artifactFlag ? "Schválit jako platný" : "Označit jako chybný"}
                        </Button>
                      </View>
                    ))}
                  </RowGroup>
                  {artifacts.length > 3 ? (
                    <Button variant="ghost" onPress={() => setArtifactsOpen((v) => !v)}>
                      {artifactsOpen ? "Zobrazit méně" : `Zobrazit všechny (${Math.min(60, artifacts.length)})`}
                    </Button>
                  ) : null}
                </>
              )}
            </>
          ) : null}

          <SectionTitle>Jak výsledek číst</SectionTitle>
          <View className="gap-stack">
            <Note>Bez dechového senzoru se dechové fáze odhadují podle paceru, ne podle skutečného dechu.</Note>
            <Note>Vyšší LF výkon ani vyšší variabilita nejsou přímým důkazem vyšší baroreflexní citlivosti.</Note>
            <Note>RMSSD a SDNN jsou doplňkové údaje, do výběru tempa nevstupují.</Note>
            <Note>Kandidátní tempo ověřte opakovaným měřením v jiný den.</Note>
          </View>
        </Column>
      </ScrollView>
    </View>
  );
}
