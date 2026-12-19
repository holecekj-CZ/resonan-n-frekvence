import { router } from "expo-router";
import { View } from "react-native";

import { IconButton, Note, PressRow, RowGroup } from "@/components/app/Rows";
import { Column, TabScreen } from "@/components/app/Screen";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { computeProtocolTotalDurationSeconds, formatDurationCs } from "@/lib/domain/pacer";
import type { ProtocolConfig } from "@/lib/domain/types";
import { cz } from "@/lib/format";
import { deleteProtocol, restoreProtocol, upsertProtocol, useStore } from "@/lib/storage/store";

let idSeq = 0;
const newId = (prefix: string) => `${prefix}-${Date.now()}-${++idSeq}`;

export default function ProtocolsScreen() {
  const { protocols } = useStore();
  const toast = useToast();

  const create = () => {
    const now = new Date().toISOString();
    const protocol: ProtocolConfig = {
      id: newId("proto"),
      name: "Nový protokol",
      description: "",
      createdAt: now,
      updatedAt: now,
      defaultInhaleRatio: 40,
      defaultExhaleRatio: 60,
      defaultRecoveryDuration: 90,
      orderMode: "manual",
      epochs: [],
    };
    upsertProtocol(protocol);
    router.push({ pathname: "/protocol/[id]", params: { id: protocol.id } });
  };

  const duplicate = (p: ProtocolConfig) => {
    const now = new Date().toISOString();
    upsertProtocol({
      ...(JSON.parse(JSON.stringify(p)) as ProtocolConfig),
      id: newId("proto"),
      name: `${p.name} (kopie)`,
      createdAt: now,
      updatedAt: now,
    });
    toast.show({ message: "Kopie protokolu vytvořena" });
  };

  const remove = (p: ProtocolConfig) => {
    const index = protocols.findIndex((x) => x.id === p.id);
    deleteProtocol(p.id);
    toast.show({ message: "Protokol odstraněn", action: { label: "Vrátit", onPress: () => restoreProtocol(p, index) } });
  };

  return (
    <TabScreen title="Protokoly">
      <Column>
        <View className="mt-inset">
          {protocols.length === 0 ? (
            <Note>Protokol určuje, která dechová tempa se budou testovat a jak dlouho.</Note>
          ) : (
            <RowGroup>
              {protocols.map((p) => (
                <PressRow
                  key={p.id}
                  title={p.name}
                  detail={
                    p.epochs.length > 0
                      ? `${p.epochs.map((e) => cz(e.breathingRateBpm, 2)).join(" · ")} dechů/min · ${formatDurationCs(computeProtocolTotalDurationSeconds(p))}`
                      : "Zatím bez temp"
                  }
                  onPress={() => router.push({ pathname: "/protocol/[id]", params: { id: p.id } })}
                  accessibilityLabel={`Upravit protokol ${p.name}`}
                  trailing={
                    <>
                      <IconButton icon="doc.on.doc" label={`Vytvořit kopii protokolu ${p.name}`} onPress={() => duplicate(p)} />
                      <IconButton icon="trash" label={`Odstranit protokol ${p.name}`} onPress={() => remove(p)} />
                    </>
                  }
                />
              ))}
            </RowGroup>
          )}
        </View>
        <Button className="mt-group" onPress={create}>
          Nový protokol
        </Button>
      </Column>
    </TabScreen>
  );
}
