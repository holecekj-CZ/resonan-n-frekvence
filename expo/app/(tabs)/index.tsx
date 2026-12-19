import { router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import { IconButton, Note, PressRow, Reading, RowGroup, ValueRow } from "@/components/app/Rows";
import { Column, SectionTitle, TabScreen } from "@/components/app/Screen";
import { Strip } from "@/components/app/Strip";
import { Button } from "@/components/ui/Button";
import { Text } from "@/components/ui/Text";
import { formatConnectionStateCs, useDevice } from "@/lib/device/DeviceContext";

export default function DeviceScreen() {
  const {
    connectionState,
    deviceName,
    unavailableReason,
    usesSystemPicker,
    foundDevices,
    currentHrBpm,
    recentRR,
    streamQualityPercent,
    lastError,
    connectionLog,
    findSensors,
    stopSearch,
    connectTo,
    disconnect,
  } = useDevice();
  const [logOpen, setLogOpen] = useState(false);

  const streaming = connectionState === "streaming";
  const scanning = connectionState === "scanning";
  const busy = connectionState === "connecting";
  const linked = streaming || connectionState === "interrupted" || busy;
  const trace = recentRR.slice(-60).map((s) => s.rrMs);

  return (
    <TabScreen title="Zařízení">
      <Column>
        <Text className="mt-inline text-[17px] leading-[22px] text-muted-foreground">
          {deviceName && linked ? `${deviceName} · ${formatConnectionStateCs(connectionState)}` : formatConnectionStateCs(connectionState)}
        </Text>
      </Column>

      <View className="mt-inset">
        <Strip
          values={trace}
          emptyText={streaming ? "Čekám na první stahy…" : "Po připojení hrudního pásu se tu rozběhne záznam intervalů mezi stahy srdce."}
          accessibilityLabel={
            trace.length >= 2 ? `Živý záznam posledních ${trace.length} RR intervalů` : "Záznam RR intervalů, zatím bez dat"
          }
        />
      </View>

      <Column>
        <View className="mt-inset flex-row gap-inset">
          <Reading label="Tep" value={currentHrBpm !== null ? String(currentHrBpm) : "—"} unit="tepů/min" />
          <Reading label="Kvalita signálu" value={streaming ? String(streamQualityPercent) : "—"} unit="%" />
        </View>

        {lastError ? (
          <View className="mt-inset">
            <Note tone="bad">{lastError}</Note>
          </View>
        ) : null}
        {unavailableReason && !lastError ? (
          <View className="mt-inset">
            <Note>{unavailableReason}</Note>
          </View>
        ) : null}

        <View className="mt-group gap-stack">
          {streaming ? (
            <>
              <Button onPress={() => router.navigate("/measure")}>Přejít na měření</Button>
              <Button variant="ghost" onPress={disconnect}>
                Odpojit senzor
              </Button>
            </>
          ) : scanning && !usesSystemPicker ? (
            <Button variant="tinted" onPress={stopSearch}>
              Zastavit hledání
            </Button>
          ) : linked ? (
            <Button variant="ghost" onPress={disconnect}>
              Zrušit připojování
            </Button>
          ) : (
            <Button disabled={unavailableReason !== null} className={unavailableReason ? "opacity-40" : undefined} onPress={() => void findSensors()}>
              Vyhledat HR senzor
            </Button>
          )}
        </View>

        {scanning && !usesSystemPicker ? (
          <>
            <SectionTitle>Nalezené senzory</SectionTitle>
            {foundDevices.length === 0 ? (
              <Note>Hledám… Nasaďte si pás a navlhčete elektrody, aby začal vysílat.</Note>
            ) : (
              <RowGroup>
                {foundDevices.map((d) => (
                  <PressRow
                    key={d.id}
                    title={d.name}
                    detail={d.rssi !== null ? `Síla signálu ${d.rssi} dBm` : undefined}
                    icon="chevron.right"
                    onPress={() => void connectTo(d)}
                    accessibilityLabel={`Připojit ${d.name}`}
                  />
                ))}
              </RowGroup>
            )}
          </>
        ) : null}

        {!linked && !scanning ? (
          <View className="mt-inset">
            <Note>
              Vyhovuje jakýkoli hrudní pás, který přes Bluetooth posílá RR intervaly (Polar, Garmin, Wahoo, Suunto a
              další).
            </Note>
          </View>
        ) : null}

        {connectionLog.length > 0 ? (
          <>
            <View className="mt-group flex-row items-center justify-between">
              <Text accessibilityRole="header" className="text-[22px] font-bold leading-[28px] text-foreground">
                Události připojení
              </Text>
              <IconButton
                icon={logOpen ? "chevron.up" : "chevron.down"}
                label={logOpen ? "Skrýt události připojení" : "Zobrazit události připojení"}
                onPress={() => setLogOpen((v) => !v)}
              />
            </View>
            {logOpen ? (
              <RowGroup>
                {connectionLog.slice(0, 12).map((ev) => (
                  <ValueRow key={ev.id} label={ev.description} value={new Date(ev.isoTime).toTimeString().slice(0, 8)} tone="warn" />
                ))}
              </RowGroup>
            ) : null}
          </>
        ) : null}
      </Column>
    </TabScreen>
  );
}
