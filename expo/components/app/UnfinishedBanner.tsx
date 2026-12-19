import { useState } from "react";
import { View } from "react-native";

import { Button } from "@/components/ui/Button";
import { Text } from "@/components/ui/Text";
import { useToast } from "@/components/ui/Toast";
import { evaluateSessionResonance } from "@/lib/analysis/resonance";
import { formatDateTimeCs } from "@/lib/format";
import { loadCheckpoint, saveCheckpoint, saveSession, useStore } from "@/lib/storage/store";

/** A test that was cut off (the app closed mid-way) waits here to be saved with its raw RR data. */
export function UnfinishedBanner({ hidden }: { hidden?: boolean }) {
  const { checkpoint } = useStore();
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  if (!checkpoint || hidden) return null;

  const recover = async () => {
    setBusy(true);
    try {
      const session = await loadCheckpoint();
      if (!session) {
        await saveCheckpoint(null);
        toast.show({ message: "Nedokončené měření se nepodařilo načíst" });
        return;
      }
      const { updatedRR, artifactEvents, evaluation } = evaluateSessionResonance(session);
      await saveSession({ ...session, status: "interrupted", rrIntervals: updatedRR, artifactEvents, evaluation });
      await saveCheckpoint(null);
      toast.show({ message: "Přerušené měření uloženo a vyhodnoceno" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View className="mt-inset rounded-card bg-card p-inset">
      <Text className="text-[17px] font-semibold leading-[22px] text-foreground">
        Nedokončené měření z {formatDateTimeCs(checkpoint.dateTimeIso)}
      </Text>
      <Text className="mt-inline text-[15px] leading-[20px] text-muted-foreground">
        Zaznamenáno {checkpoint.rrCount} RR intervalů.
      </Text>
      <View className="mt-item flex-row gap-stack">
        <Button className="flex-1" disabled={busy} onPress={() => void recover()}>
          Uložit a vyhodnotit
        </Button>
        <Button variant="ghost" disabled={busy} onPress={() => void saveCheckpoint(null)}>
          Zahodit
        </Button>
      </View>
    </View>
  );
}
