import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { IconButton, Note } from "@/components/app/Rows";
import { Column, SectionTitle } from "@/components/app/Screen";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Text } from "@/components/ui/Text";
import { useToast } from "@/components/ui/Toast";
import {
  computeCyclePlan,
  computeProtocolTotalDurationSeconds,
  formatDurationCs,
  validateProtocolConfig,
} from "@/lib/domain/pacer";
import type { EpochConfig, ProtocolConfig } from "@/lib/domain/types";
import { cz, parseNumberCs } from "@/lib/format";
import { getStore, upsertProtocol } from "@/lib/storage/store";
import { space, useSignalColors } from "@/lib/theme";

let idSeq = 0;
const newId = () => `ep-${Date.now()}-${++idSeq}`;

/** A number field that keeps what the person typed and commits a clean value when they leave it. */
function NumberField({
  label,
  value,
  digits = 0,
  min,
  max,
  onCommit,
}: {
  label: string;
  value: number;
  digits?: number;
  min: number;
  max: number;
  onCommit: (value: number) => void;
}) {
  const [text, setText] = useState(cz(value, digits));
  useEffect(() => setText(cz(value, digits)), [value, digits]);
  return (
    <View className="flex-1" style={{ minWidth: 130 }}>
      <Text className="mb-inline text-[13px] leading-[18px] text-muted-foreground">{label}</Text>
      <Input
        accessibilityLabel={label}
        keyboardType="decimal-pad"
        value={text}
        onChangeText={setText}
        onEndEditing={() => {
          const parsed = parseNumberCs(text);
          if (!Number.isFinite(parsed)) {
            setText(cz(value, digits));
            return;
          }
          const clamped = Math.min(max, Math.max(min, parsed));
          onCommit(clamped);
          setText(cz(clamped, digits));
        }}
      />
    </View>
  );
}

export default function ProtocolEditor() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const signal = useSignalColors();
  const [draft, setDraft] = useState<ProtocolConfig | null>(
    () => getStore().protocols.find((p) => p.id === id) ?? null,
  );
  const [tempoText, setTempoText] = useState("");

  // Every change is kept at once: nothing typed here is lost by leaving the screen.
  const update = (fn: (p: ProtocolConfig) => ProtocolConfig) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const next = fn(prev);
      const saved = {
        ...next,
        epochs: next.epochs.map((ep, i) => ({ ...ep, sequenceNumber: i + 1 })),
        updatedAt: new Date().toISOString(),
      };
      upsertProtocol(saved);
      return saved;
    });
  };

  if (!draft) {
    return (
      <View className="flex-1 items-center justify-center gap-inset bg-background px-margin">
        <Text className="text-center text-[22px] font-bold leading-[28px] text-foreground">Protokol nebyl nalezen</Text>
        <Button onPress={() => router.back()}>Zpět</Button>
      </View>
    );
  }

  const validation = validateProtocolConfig(draft);
  const patchEpoch = (epochId: string, patch: Partial<EpochConfig>) =>
    update((p) => ({ ...p, epochs: p.epochs.map((e) => (e.id === epochId ? { ...e, ...patch } : e)) }));

  const addTempos = () => {
    const values = tempoText
      .split(/[;\s]+|,(?=\s)/)
      .map(parseNumberCs)
      .filter((n) => Number.isFinite(n) && n >= 2 && n <= 20);
    if (values.length === 0) {
      toast.show({ message: "Zadejte tempo mezi 2 a 20 dechy za minutu" });
      return;
    }
    update((p) => ({
      ...p,
      epochs: [
        ...p.epochs,
        ...values.map((bpm) => ({
          id: newId(),
          sequenceNumber: 0,
          breathingRateBpm: bpm,
          totalDurationSeconds: 210,
          adaptationDurationSeconds: 45,
          inhaleRatio: p.defaultInhaleRatio,
          exhaleRatio: p.defaultExhaleRatio,
          holdAfterInhaleSeconds: 0,
          holdAfterExhaleSeconds: 0,
          recoveryAfterSeconds: p.defaultRecoveryDuration,
        })),
      ],
    }));
    setTempoText("");
  };

  const applyAll = (total: number, adaptation: number, recovery: number) => {
    update((p) => ({
      ...p,
      defaultRecoveryDuration: recovery,
      epochs: p.epochs.map((e) => ({
        ...e,
        totalDurationSeconds: total,
        adaptationDurationSeconds: adaptation,
        recoveryAfterSeconds: recovery,
      })),
    }));
    toast.show({ message: "Délky nastaveny pro všechna tempa" });
  };

  const move = (index: number, delta: -1 | 1) =>
    update((p) => {
      const target = index + delta;
      if (target < 0 || target >= p.epochs.length) return p;
      const copy = [...p.epochs];
      [copy[index], copy[target]] = [copy[target]!, copy[index]!];
      return { ...p, epochs: copy };
    });

  const shuffle = () =>
    update((p) => {
      const copy = [...p.epochs];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j]!, copy[i]!];
      }
      return { ...p, orderMode: "randomized", epochs: copy };
    });

  const removeEpoch = (epoch: EpochConfig, index: number) => {
    update((p) => ({ ...p, epochs: p.epochs.filter((e) => e.id !== epoch.id) }));
    toast.show({
      message: "Tempo odebráno",
      action: {
        label: "Vrátit",
        onPress: () =>
          update((p) => {
            const copy = [...p.epochs];
            copy.splice(Math.min(index, copy.length), 0, epoch);
            return { ...p, epochs: copy };
          }),
      },
    });
  };

  const canRun = validation.errors.length === 0 && draft.epochs.length > 0;

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <ScrollView
        className="flex-1 bg-background"
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: insets.bottom + space.group }}
      >
        <Column>
          <Text className="mb-inline mt-inset text-[13px] leading-[18px] text-muted-foreground">Název</Text>
          <Input accessibilityLabel="Název protokolu" value={draft.name} onChangeText={(name) => update((p) => ({ ...p, name }))} />
          <Text className="mt-stack text-[15px] leading-[20px] text-muted-foreground" style={{ fontVariant: ["tabular-nums"] }}>
            {draft.epochs.length} temp · celý test {formatDurationCs(computeProtocolTotalDurationSeconds(draft))}
          </Text>

          {validation.errors.map((e, i) => (
            <View key={`e${i}`} className="mt-stack">
              <Note tone="bad">{e}</Note>
            </View>
          ))}
          {[...new Set(validation.warnings)].map((w, i) => (
            <Text key={`w${i}`} className="mt-stack text-[15px] leading-[20px]" style={{ color: signal.warn }}>
              {w}
            </Text>
          ))}

          <SectionTitle>Přidat tempa</SectionTitle>
          <View className="flex-row gap-stack">
            <Input
              className="flex-1"
              accessibilityLabel="Tempa v dechech za minutu"
              placeholder="např. 6,5 6 5,5"
              keyboardType="numbers-and-punctuation"
              value={tempoText}
              onChangeText={setTempoText}
              onSubmitEditing={addTempos}
            />
            <Button variant="tinted" onPress={addTempos}>
              Přidat
            </Button>
          </View>
          <View className="mt-stack">
            <Note>Více temp oddělte mezerou. Jednotka: dechy za minutu.</Note>
          </View>

          {draft.epochs.length > 0 ? (
            <>
              <SectionTitle>Délky pro všechna tempa</SectionTitle>
              <View className="flex-row flex-wrap gap-stack">
                <Button variant="tinted" onPress={() => applyAll(150, 30, 60)}>
                  Krátký: 150 s
                </Button>
                <Button variant="tinted" onPress={() => applyAll(210, 45, 90)}>
                  Doporučený: 210 s
                </Button>
                <Button variant="tinted" onPress={() => applyAll(300, 60, 120)}>
                  Dlouhý: 300 s
                </Button>
              </View>
              <View className="mt-stack">
                <Note>Krátký: adaptace 30 s, přestávka 60 s. Doporučený: 45 s a 90 s. Dlouhý: 60 s a 120 s.</Note>
              </View>

              <View className="mt-group flex-row items-center justify-between">
                <Text accessibilityRole="header" className="text-[22px] font-bold leading-[28px] text-foreground">
                  Tempa
                </Text>
                {draft.epochs.length > 1 ? (
                  <Button variant="ghost" onPress={shuffle}>
                    Promíchat pořadí
                  </Button>
                ) : null}
              </View>

              {draft.epochs.map((ep, idx) => {
                let cycle = "neplatné nastavení fází";
                try {
                  const plan = computeCyclePlan(
                    ep.breathingRateBpm,
                    ep.inhaleRatio,
                    ep.exhaleRatio,
                    ep.holdAfterInhaleSeconds,
                    ep.holdAfterExhaleSeconds,
                  );
                  cycle = `nádech ${cz(plan.inhaleDurationSeconds, 1)} s, výdech ${cz(plan.exhaleDurationSeconds, 1)} s`;
                } catch {
                  // keeps the fallback text
                }
                const analysis = Math.max(0, ep.totalDurationSeconds - ep.adaptationDurationSeconds);
                return (
                  <View key={ep.id} className="mt-item rounded-card bg-card p-inset">
                    <View className="flex-row items-center">
                      <View className="flex-1">
                        <Text className="text-[17px] font-semibold leading-[22px] text-foreground">
                          {idx + 1}. {cz(ep.breathingRateBpm, 2)} dechů/min
                        </Text>
                        <Text className="text-[13px] leading-[18px] text-muted-foreground">
                          {cycle} · analýza {formatDurationCs(analysis)}
                        </Text>
                      </View>
                      <IconButton icon="arrow.up" label={`Posunout tempo ${idx + 1} nahoru`} disabled={idx === 0} onPress={() => move(idx, -1)} />
                      <IconButton
                        icon="arrow.down"
                        label={`Posunout tempo ${idx + 1} dolů`}
                        disabled={idx === draft.epochs.length - 1}
                        onPress={() => move(idx, 1)}
                      />
                      <IconButton icon="trash" label={`Odebrat tempo ${idx + 1}`} onPress={() => removeEpoch(ep, idx)} />
                    </View>
                    <View className="mt-item flex-row flex-wrap gap-item">
                      <NumberField label="Tempo (dechy/min)" value={ep.breathingRateBpm} digits={2} min={2} max={20} onCommit={(v) => patchEpoch(ep.id, { breathingRateBpm: v })} />
                      <NumberField label="Celkem (s)" value={ep.totalDurationSeconds} min={30} max={1800} onCommit={(v) => patchEpoch(ep.id, { totalDurationSeconds: Math.round(v) })} />
                      <NumberField label="Adaptace (s)" value={ep.adaptationDurationSeconds} min={0} max={600} onCommit={(v) => patchEpoch(ep.id, { adaptationDurationSeconds: Math.round(v) })} />
                      <NumberField label="Přestávka po (s)" value={ep.recoveryAfterSeconds} min={0} max={600} onCommit={(v) => patchEpoch(ep.id, { recoveryAfterSeconds: Math.round(v) })} />
                      <NumberField label="Nádech (%)" value={ep.inhaleRatio} min={15} max={80} onCommit={(v) => patchEpoch(ep.id, { inhaleRatio: Math.round(v), exhaleRatio: 100 - Math.round(v) })} />
                      <NumberField label="Zádrž po nádechu (s)" value={ep.holdAfterInhaleSeconds} digits={1} min={0} max={10} onCommit={(v) => patchEpoch(ep.id, { holdAfterInhaleSeconds: v })} />
                      <NumberField label="Zádrž po výdechu (s)" value={ep.holdAfterExhaleSeconds} digits={1} min={0} max={10} onCommit={(v) => patchEpoch(ep.id, { holdAfterExhaleSeconds: v })} />
                    </View>
                  </View>
                );
              })}
            </>
          ) : null}

          <Button
            className={`mt-group min-h-[52px] ${canRun ? "" : "opacity-40"}`}
            disabled={!canRun}
            onPress={() => router.navigate({ pathname: "/measure", params: { protocolId: draft.id, repeatBpm: "" } })}
          >
            Použít pro měření
          </Button>
          <View className="mt-stack">
            <Note>Změny se ukládají průběžně. Při spuštění testu se protokol zkopíruje, pozdější úpravy uložená měření nezmění.</Note>
          </View>
        </Column>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
