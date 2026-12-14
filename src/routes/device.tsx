import { createFileRoute, Link } from "@tanstack/react-router";
import { Bluetooth, Cpu, HeartPulse, PlugZap, Radio, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatConnectionStateCs, useDevice } from "@/lib/device/DeviceContext";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";

export const Route = createFileRoute("/device")({
  head: () => ({
    meta: [
      { title: "Připojení zařízení | Rezonance HRV" },
      {
        name: "description",
        content:
          "Připojení hrudního pásu Polar H10 přes Web Bluetooth (Heart Rate Service 0x180D) a simulátor RR streamu.",
      },
      { property: "og:title", content: "Připojení zařízení | Rezonance HRV" },
      {
        property: "og:description",
        content: "Připojení Polar H10, živý RR stream a diagnostika kvality signálu.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: DevicePage,
});

function DevicePage() {
  const {
    connectionState,
    deviceName,
    isSimulated,
    webBluetoothSupported,
    currentHrBpm,
    recentRR,
    streamQualityPercent,
    lastError,
    connectionLog,
    simulatorSettings,
    updateSimulatorSettings,
    connectPolarH10,
    startSimulator,
    disconnect,
  } = useDevice();

  const chartData = recentRR.slice(-50).map((s) => ({
    seq: s.sequence,
    rrMs: Math.round(s.rrMs),
    hrBpm: s.hrBpm,
  }));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-border pb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Připojení zařízení a RR stream</h1>
          <p className="text-sm text-muted-foreground">
            Přímý příjem RR intervalů z Polar H10 (BLE GATT 0x180D / 0x2A37, převod 1/1024 s) nebo
            simulátor pro vývoj a ověření analýzy.
          </p>
        </div>
        {connectionState === "streaming" && (
          <Button asChild>
            <Link to="/measure">Přejít na měření</Link>
          </Button>
        )}
      </div>

      {lastError && (
        <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{lastError}</span>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Bluetooth className="h-4 w-4 text-primary" />
              Polar H10 (Web Bluetooth BLE)
            </CardTitle>
            <CardDescription>
              Standardní BLE Heart Rate Service. Zpracovává více RR intervalů v jednom paketu a
              rekonstruuje monotónní časovou osu.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                onClick={() => void connectPolarH10()}
                disabled={connectionState === "scanning" || connectionState === "connecting"}
              >
                <Radio className="h-4 w-4" />
                Vyhledat a připojit Polar H10
              </Button>
              {connectionState !== "disconnected" && (
                <Button variant="outline" onClick={disconnect}>
                  <PlugZap className="h-4 w-4" />
                  Odpojit
                </Button>
              )}
            </div>

            {!webBluetoothSupported && (
              <p className="text-xs text-muted-foreground rounded-md bg-muted p-3">
                Web Bluetooth není v tomto prohlížeči dostupný (podporováno v Chrome/Edge na
                Androidu, macOS a Windows). Pro testování aplikace použijte vestavěný simulátor RR
                streamu.
              </p>
            )}

            <div className="grid grid-cols-3 gap-2 rounded-md border border-border p-3 text-center">
              <div>
                <div className="text-[11px] text-muted-foreground">Stav</div>
                <div className="mt-0.5 text-sm font-semibold">
                  {formatConnectionStateCs(connectionState)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-muted-foreground">Aktuální HR</div>
                <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-primary">
                  {currentHrBpm !== null ? `${currentHrBpm} BPM` : "—"}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-muted-foreground">Kvalita RR</div>
                <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums">
                  {connectionState === "streaming" ? `${streamQualityPercent} %` : "—"}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center justify-between text-base">
              <span className="flex items-center gap-2">
                <Cpu className="h-4 w-4 text-primary" />
                Simulátor RR streamu Polar H10
              </span>
              <Badge className="bg-signal-simulated text-signal-simulated-foreground hover:bg-signal-simulated">
                Vždy označeno jako simulace
              </Badge>
            </CardTitle>
            <CardDescription>
              Generuje sinusovou RSA modulaci, šum, artefakty i výpadky BLE pro validaci algoritmů
              bez fyzického pásu.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="sim-hr" className="text-xs">
                  Základní HR (BPM)
                </Label>
                <Input
                  id="sim-hr"
                  type="number"
                  min={42}
                  max={110}
                  value={simulatorSettings.baselineHrBpm}
                  onChange={(e) =>
                    updateSimulatorSettings({ baselineHrBpm: Number(e.target.value) || 62 })
                  }
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="sim-rf" className="text-xs">
                  Skrytá rezonanční frekvence (BPM)
                </Label>
                <Input
                  id="sim-rf"
                  type="number"
                  step={0.25}
                  min={3.0}
                  max={7.5}
                  value={simulatorSettings.trueResonanceBpm}
                  onChange={(e) =>
                    updateSimulatorSettings({ trueResonanceBpm: Number(e.target.value) || 4.5 })
                  }
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="sim-amp" className="text-xs">
                  Max. RSA amplituda HR (BPM)
                </Label>
                <Input
                  id="sim-amp"
                  type="number"
                  min={2}
                  max={35}
                  value={simulatorSettings.maxRsaAmplitudeBpm}
                  onChange={(e) =>
                    updateSimulatorSettings({ maxRsaAmplitudeBpm: Number(e.target.value) || 16 })
                  }
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="sim-art" className="text-xs">
                  Pravděpodobnost artefaktů (%)
                </Label>
                <Input
                  id="sim-art"
                  type="number"
                  min={0}
                  max={15}
                  step={0.5}
                  value={Number((simulatorSettings.artifactProbability * 100).toFixed(1))}
                  onChange={(e) =>
                    updateSimulatorSettings({
                      artifactProbability: Math.max(0, Math.min(0.15, Number(e.target.value) / 100)),
                    })
                  }
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={startSimulator}>
                Spustit simulátor RR streamu
              </Button>
              {isSimulated && (
                <Button variant="outline" onClick={disconnect}>
                  Zastavit simulátor
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center justify-between text-base">
            <span className="flex items-center gap-2">
              <HeartPulse className="h-4 w-4 text-primary" />
              Živý RR tachogram (posledních 50 tepů)
            </span>
            <span className="text-xs font-normal text-muted-foreground">
              {deviceName ?? "Bez aktivního zdroje"}
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {chartData.length < 2 ? (
            <div className="h-52 flex items-center justify-center text-sm text-muted-foreground border border-dashed border-border rounded-md">
              Připojte Polar H10 nebo spusťte simulátor pro zobrazení živých RR intervalů (ms).
            </div>
          ) : (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={{ top: 8, right: 12, bottom: 8, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis
                    dataKey="seq"
                    tick={{ fontSize: 11 }}
                    label={{ value: "Pořadí tepu", position: "insideBottom", offset: -4, fontSize: 11 }}
                  />
                  <YAxis
                    domain={["auto", "auto"]}
                    tick={{ fontSize: 11 }}
                    label={{ value: "RR (ms)", angle: -90, position: "insideLeft", fontSize: 11 }}
                  />
                  <Tooltip
                    formatter={(value: number) => [`${value} ms`, "Surové RR"]}
                    labelFormatter={(label) => `Tep #${label}`}
                  />
                  <Line
                    type="monotone"
                    dataKey="rrMs"
                    stroke="var(--primary)"
                    strokeWidth={2}
                    dot={{ r: 2 }}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Záznam událostí připojení</CardTitle>
        </CardHeader>
        <CardContent>
          {connectionLog.length === 0 ? (
            <p className="text-xs text-muted-foreground">Zatím nebyly zaznamenány žádné události.</p>
          ) : (
            <div className="max-h-48 overflow-y-auto divide-y divide-border text-xs">
              {connectionLog.map((ev) => (
                <div key={ev.id} className="flex items-center justify-between gap-3 py-1.5">
                  <span className="font-mono text-muted-foreground shrink-0">
                    {new Date(ev.isoTime).toLocaleTimeString("cs-CZ")}
                  </span>
                  <span className="flex-1 text-foreground">{ev.description}</span>
                  <Badge variant="outline" className="text-[10px]">
                    {ev.eventType}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}