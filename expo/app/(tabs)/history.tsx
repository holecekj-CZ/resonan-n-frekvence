import { router } from "expo-router";
import { View } from "react-native";

import { IconButton, Note, PressRow, RowGroup } from "@/components/app/Rows";
import { Column, SectionTitle, TabScreen } from "@/components/app/Screen";
import { UnfinishedBanner } from "@/components/app/UnfinishedBanner";
import { TrendChart } from "@/components/charts";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { confidenceLabelCs, cz, formatDateCs, formatDateTimeCs } from "@/lib/format";
import { deleteSession, loadSession, saveSession, useStore, type SessionSummary } from "@/lib/storage/store";

export default function HistoryScreen() {
  const { sessions } = useStore();
  const toast = useToast();

  const remove = async (summary: SessionSummary) => {
    // The full record is read first, so Undo can put it back exactly as it was.
    const full = await loadSession(summary.id);
    await deleteSession(summary.id);
    toast.show({
      message: "Měření odstraněno",
      ...(full ? { action: { label: "Vrátit", onPress: () => void saveSession(full) } } : {}),
    });
  };

  const trend = [...sessions]
    .reverse()
    .filter((s) => s.candidateBpm !== null)
    .map((s) => ({ x: formatDateTimeCs(s.dateTimeIso), y: s.candidateBpm, tick: formatDateCs(s.dateTimeIso) }));
  const last = trend[trend.length - 1];

  return (
    <TabScreen title="Historie">
      <Column>
        <UnfinishedBanner />

        {trend.length >= 2 && last ? (
          <View className="mt-inset">
            <TrendChart
              data={trend}
              unit="dechů/min"
              label="Poslední kandidátní tempo"
              period={last.x}
              format={(v) => cz(v, 2)}
              summary={`Kandidátní tempo z ${trend.length} měření. Shoda do ±0,5 dechu/min znamená stabilní odhad.`}
              accessibilityLabel="Kandidátní rezonanční tempo v čase"
            />
          </View>
        ) : null}

        {sessions.length === 0 ? (
          <View className="mt-group gap-item">
            <Note>Tady se objeví vaše dokončená měření s výsledkem a možností exportu.</Note>
            <Button variant="tinted" onPress={() => router.navigate("/measure")}>
              Připravit první měření
            </Button>
          </View>
        ) : (
          <>
            <SectionTitle>Měření</SectionTitle>
            <RowGroup>
              {sessions.map((s) => (
                <PressRow
                  key={s.id}
                  title={s.candidateBpm !== null ? `${cz(s.candidateBpm, 2)} dechů/min` : "Tempo nelze určit"}
                  detail={`${formatDateTimeCs(s.dateTimeIso)} · ${s.protocolName}${s.status === "completed" ? "" : " · přerušeno"}${
                    s.candidateBpm !== null ? ` · spolehlivost ${confidenceLabelCs(s.confidence)}` : ""
                  }`}
                  onPress={() => router.push({ pathname: "/results/[id]", params: { id: s.id } })}
                  accessibilityLabel={`Otevřít výsledek z ${formatDateTimeCs(s.dateTimeIso)}`}
                  trailing={<IconButton icon="trash" label={`Odstranit měření z ${formatDateTimeCs(s.dateTimeIso)}`} onPress={() => void remove(s)} />}
                />
              ))}
            </RowGroup>
          </>
        )}
      </Column>
    </TabScreen>
  );
}
