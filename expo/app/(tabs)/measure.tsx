import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { View } from "react-native";

import { Note, PressRow, RowGroup, ValueRow } from "@/components/app/Rows";
import { Column, SectionTitle, TabScreen } from "@/components/app/Screen";
import { UnfinishedBanner } from "@/components/app/UnfinishedBanner";
import { SegmentedControl, Toggle } from "@/components/native";
import { Button } from "@/components/ui/Button";
import { Text } from "@/components/ui/Text";
import { useToast } from "@/components/ui/Toast";
import { primeVoice, voiceAvailable } from "@/lib/device/cues";
import { formatConnectionStateCs, useDevice } from "@/lib/device/DeviceContext";
import { computeProtocolTotalDurationSeconds, formatDurationCs, validateProtocolConfig } from "@/lib/domain/pacer";
import { cz } from "@/lib/format";
import { setPrefs, useStore, type PacerType } from "@/lib/storage/store";

const SAFETY = [
  "Dýchejte přirozeně a uvolněně, pomalu, ale ne zhluboka.",
  "Nezvětšujte záměrně dechový objem a nedělejte dlouhé zádrže.",
  "Během měření klidně seďte a nemluvte.",
  "Při závrati, dušnosti nebo nepříjemných pocitech test ihned ukončete.",
];

export default function MeasureScreen() {
  const params = useLocalSearchParams<{ protocolId?: string; repeatBpm?: string }>();
  const { protocols, prefs } = useStore();
  const { connectionState, currentHrBpm, streamQualityPercent } = useDevice();
  const toast = useToast();
  const [ready, setReady] = useState(false);
  const [repeatBpm, setRepeatBpm] = useState<number | null>(null);

  useEffect(() => {
    if (params.protocolId && protocols.some((p) => p.id === params.protocolId)) {
      setPrefs({ lastProtocolId: params.protocolId });
    }
    const bpm = params.repeatBpm ? Number(params.repeatBpm) : Number.NaN;
    setRepeatBpm(Number.isFinite(bpm) ? bpm : null);
  }, [params.protocolId, params.repeatBpm, protocols]);

  const selected = useMemo(
    () => protocols.find((p) => p.id === prefs.lastProtocolId) ?? protocols[0] ?? null,
    [prefs.lastProtocolId, protocols],
  );
  const repeatEpochs = selected && repeatBpm !== null
    ? selected.epochs.filter((e) => Math.abs(e.breathingRateBpm - repeatBpm) < 0.01)
    : [];
  const repeating = repeatEpochs.length > 0;

  const streamReady = connectionState === "streaming";
  const validation = selected ? validateProtocolConfig(selected) : null;
  const protocolOk = selected !== null && selected.epochs.length > 0 && validation?.errors.length === 0;
  const canStart = streamReady && protocolOk && ready;
  const blocker = !streamReady
    ? "Nejprve připojte HR senzor."
    : !protocolOk
      ? (validation?.errors[0] ?? "Vyberte protokol s alespoň jedním tempem.")
      : !ready
        ? "Potvrďte, že jste si přečetli bezpečnostní pokyny."
        : null;

  const onVoice = (enabled: boolean) => {
    setPrefs({ voiceEnabled: enabled });
    if (!enabled) return;
    void primeVoice("Hlasové pokyny zapnuty").then((status) => {
      if (status === "unsupported") toast.show({ message: "Hlasové pokyny tady nejsou dostupné" });
      else if (status === "no_czech_voice") toast.show({ message: "V telefonu chybí český hlas, pokyny může číst jiný jazyk" });
    });
  };

  const start = () => {
    if (!selected || !canStart) return;
    router.push({
      pathname: "/run",
      params: repeating ? { protocolId: selected.id, repeatBpm: String(repeatBpm) } : { protocolId: selected.id },
    });
  };

  return (
    <TabScreen title="Měření">
      <Column>
        <UnfinishedBanner />

        <SectionTitle>Signál</SectionTitle>
        <RowGroup>
          <ValueRow label="HR senzor" value={formatConnectionStateCs(connectionState)} tone={streamReady ? "default" : "bad"} />
          <ValueRow label="Tep" value={currentHrBpm !== null ? `${currentHrBpm} tepů/min` : "—"} />
          <ValueRow label="Kvalita signálu" value={streamReady ? `${streamQualityPercent} %` : "—"} />
        </RowGroup>
        {!streamReady ? (
          <Button variant="tinted" className="mt-item" onPress={() => router.navigate("/")}>
            Připojit HR senzor
          </Button>
        ) : streamQualityPercent < 70 ? (
          <View className="mt-stack">
            <Note>Kvalita je pod 70 % — navlhčete elektrody a utáhněte pás.</Note>
          </View>
        ) : null}

        <SectionTitle>Protokol</SectionTitle>
        {protocols.length === 0 ? (
          <Note>Zatím nemáte žádný protokol. Vytvořte jej na kartě Protokoly.</Note>
        ) : (
          <RowGroup>
            {protocols.map((p) => {
              const isSelected = p.id === selected?.id;
              return (
                <PressRow
                  key={p.id}
                  title={p.name}
                  detail={`${p.epochs.map((e) => cz(e.breathingRateBpm, 2)).join(" · ")} dechů/min · ${formatDurationCs(computeProtocolTotalDurationSeconds(p))}`}
                  icon={isSelected ? "checkmark.circle.fill" : "circle"}
                  selected={isSelected}
                  onPress={() => {
                    setPrefs({ lastProtocolId: p.id });
                    setRepeatBpm(null);
                  }}
                />
              );
            })}
          </RowGroup>
        )}
        {repeating ? (
          <View className="mt-stack flex-row items-center gap-item">
            <Text className="flex-1 text-[15px] leading-[20px] text-muted-foreground">
              Zopakuje se jen tempo {cz(repeatBpm ?? 0, 2)} dechů/min.
            </Text>
            <Button variant="ghost" onPress={() => setRepeatBpm(null)}>
              Celý protokol
            </Button>
          </View>
        ) : null}
        {validation && validation.warnings.length > 0 && protocolOk ? (
          <View className="mt-stack">
            <Note>{validation.warnings[0]}</Note>
          </View>
        ) : null}

        <SectionTitle>Pacer a pokyny</SectionTitle>
        <SegmentedControl<PacerType>
          options={[
            { label: "Kruh", value: "circle" },
            { label: "Křivka", value: "curve" },
          ]}
          value={prefs.pacerType}
          onChange={(pacerType) => setPrefs({ pacerType })}
        />
        <View className="mt-item">
          <RowGroup>
            <Toggle label="Zvukový signál" value={prefs.soundEnabled} onChange={(soundEnabled) => setPrefs({ soundEnabled })} />
            <Toggle
              label="Hlasové pokyny"
              detail={voiceAvailable() ? undefined : "V této verzi aplikace nejsou dostupné"}
              disabled={!voiceAvailable()}
              value={prefs.voiceEnabled && voiceAvailable()}
              onChange={onVoice}
            />
            <Toggle label="Vibrace" value={prefs.hapticsEnabled} onChange={(hapticsEnabled) => setPrefs({ hapticsEnabled })} />
          </RowGroup>
        </View>

        <SectionTitle>Než začnete</SectionTitle>
        <View className="gap-stack">
          {SAFETY.map((line) => (
            <View key={line} className="flex-row gap-stack">
              <Text className="text-[17px] leading-[22px] text-muted-foreground">•</Text>
              <Text className="flex-1 text-[17px] leading-[22px] text-foreground">{line}</Text>
            </View>
          ))}
        </View>
        <View className="mt-item">
          <Toggle label="Pokyny jsem si přečetl(a)" value={ready} onChange={setReady} />
        </View>

        <View className="mt-group gap-stack">
          <Button
            className={`min-h-[52px] ${canStart ? "" : "opacity-40"}`}
            disabled={!canStart}
            accessibilityState={{ disabled: !canStart }}
            onPress={start}
          >
            Zahájit měření
          </Button>
          {blocker ? <Note>{blocker}</Note> : <Note>Test lze kdykoli ukončit, naměřená data se uloží.</Note>}
        </View>
      </Column>
    </TabScreen>
  );
}
