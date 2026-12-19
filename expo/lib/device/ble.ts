import { NativeModules, PermissionsAndroid, Platform } from "react-native";
import type * as BlePlxModule from "react-native-ble-plx";

import type { BleAdapter, BleConnection, BleHandlers, FoundDevice } from "./ble.types";

// The Bluetooth module is part of the installed app only; without it the screen says so instead of crashing.
const BlePlx: typeof BlePlxModule | null = NativeModules.BlePlx ? require("react-native-ble-plx") : null;

const HEART_RATE_SERVICE = "0000180d-0000-1000-8000-00805f9b34fb";
const HEART_RATE_MEASUREMENT = "00002a37-0000-1000-8000-00805f9b34fb";

let manager: BlePlxModule.BleManager | null = null;

function getManager(): BlePlxModule.BleManager {
  if (!BlePlx) throw new Error("Bluetooth není v této verzi aplikace dostupný.");
  manager ??= new BlePlx.BleManager();
  return manager;
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** The library hands characteristic values over as base64 text. */
export function base64ToBytes(text: string): Uint8Array {
  const clean = text.replace(/[^A-Za-z0-9+/]/g, "");
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let acc = 0;
  let bits = 0;
  let n = 0;
  for (let i = 0; i < clean.length; i++) {
    acc = (acc << 6) | B64.indexOf(clean[i]!);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[n++] = (acc >> bits) & 0xff;
    }
  }
  return out.subarray(0, n);
}

async function waitForPoweredOn(): Promise<void> {
  const m = getManager();
  const current = await m.state();
  if (current === "PoweredOn") return;
  if (current === "PoweredOff") throw new Error("Bluetooth je vypnutý. Zapněte jej v nastavení telefonu.");
  if (current === "Unauthorized") throw new Error("Aplikace nemá povolený přístup k Bluetooth.");
  if (current === "Unsupported") throw new Error("Tento telefon nepodporuje Bluetooth Low Energy.");
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      sub.remove();
      reject(new Error("Bluetooth není připravený. Zkontrolujte, že je zapnutý."));
    }, 5000);
    const sub = m.onStateChange((next) => {
      if (next === "PoweredOn") {
        clearTimeout(timer);
        sub.remove();
        resolve();
      }
    }, true);
  });
}

export const ble: BleAdapter = {
  unavailableReason() {
    return BlePlx
      ? null
      : "Tato verze aplikace neobsahuje Bluetooth. Nainstalujte aktuální verzi aplikace do telefonu.";
  },

  usesSystemPicker: false,

  async ensurePermission() {
    if (Platform.OS !== "android") return true;
    const api = typeof Platform.Version === "number" ? Platform.Version : Number(Platform.Version);
    if (api >= 31) {
      const result = await PermissionsAndroid.requestMultiple([
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
      ]);
      return Object.values(result).every((r) => r === PermissionsAndroid.RESULTS.GRANTED);
    }
    // Android 11 and older tie Bluetooth scanning to the location permission.
    const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION);
    return result === PermissionsAndroid.RESULTS.GRANTED;
  },

  scan(onFound, onError) {
    let stopped = false;
    void (async () => {
      try {
        await waitForPoweredOn();
        if (stopped) return;
        await getManager().startDeviceScan([HEART_RATE_SERVICE], { allowDuplicates: false }, (error, device) => {
          if (error) {
            onError(error.message);
            return;
          }
          if (!device) return;
          const found: FoundDevice = {
            id: device.id,
            name: device.name ?? device.localName ?? "HR senzor",
            rssi: device.rssi,
          };
          onFound(found);
        });
      } catch (err) {
        onError(err instanceof Error ? err.message : "Vyhledávání se nezdařilo.");
      }
    })();
    return () => {
      stopped = true;
      void manager?.stopDeviceScan().catch(() => {});
    };
  },

  async pick() {
    return null;
  },

  async connect(deviceId: string, handlers: BleHandlers): Promise<BleConnection> {
    const m = getManager();
    await waitForPoweredOn();
    const device = await m.connectToDevice(deviceId, { timeout: 10000 });
    await device.discoverAllServicesAndCharacteristics();

    let closed = false;
    const monitor = device.monitorCharacteristicForService(
      HEART_RATE_SERVICE,
      HEART_RATE_MEASUREMENT,
      (error, characteristic) => {
        if (error || !characteristic?.value) return;
        const bytes = base64ToBytes(characteristic.value);
        handlers.onPacket(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength));
      },
    );
    const disconnectSub = m.onDeviceDisconnected(deviceId, () => {
      disconnectSub.remove();
      monitor.remove();
      if (!closed) handlers.onDisconnected();
    });

    return {
      disconnect() {
        closed = true;
        monitor.remove();
        disconnectSub.remove();
        void m.cancelDeviceConnection(deviceId).catch(() => {});
      },
    };
  },
};
