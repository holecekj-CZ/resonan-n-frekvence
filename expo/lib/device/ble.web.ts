import type { BleAdapter, BleConnection, BleHandlers, FoundDevice } from "./ble.types";

const HEART_RATE_SERVICE = 0x180d;
const HEART_RATE_MEASUREMENT = 0x2a37;

interface WebCharacteristic extends EventTarget {
  value?: DataView;
  startNotifications(): Promise<WebCharacteristic>;
  stopNotifications(): Promise<WebCharacteristic>;
}
interface WebServer {
  connected: boolean;
  connect(): Promise<WebServer>;
  disconnect(): void;
  getPrimaryService(uuid: number): Promise<{ getCharacteristic(uuid: number): Promise<WebCharacteristic> }>;
}
interface WebDevice extends EventTarget {
  id: string;
  name?: string;
  gatt?: WebServer;
}
interface WebBluetooth {
  requestDevice(options: unknown): Promise<WebDevice>;
}

const picked = new Map<string, WebDevice>();

function bluetooth(): WebBluetooth | null {
  const nav = navigator as unknown as { bluetooth?: WebBluetooth };
  return typeof nav.bluetooth?.requestDevice === "function" ? nav.bluetooth : null;
}

/** In a browser the sensor is reached through Web Bluetooth (Chrome and Edge). */
export const ble: BleAdapter = {
  unavailableReason() {
    return bluetooth() ? null : "Bluetooth tady není dostupný. V telefonu s nainstalovanou aplikací funguje.";
  },

  usesSystemPicker: true,

  async ensurePermission() {
    return true;
  },

  scan() {
    return () => {};
  },

  async pick(): Promise<FoundDevice | null> {
    const bt = bluetooth();
    if (!bt) return null;
    try {
      const device = await bt.requestDevice({
        filters: [{ services: [HEART_RATE_SERVICE] }],
        optionalServices: [HEART_RATE_SERVICE],
      });
      picked.set(device.id, device);
      return { id: device.id, name: device.name ?? "HR senzor", rssi: null };
    } catch (err) {
      if (err instanceof Error && /cancel/i.test(err.message)) return null;
      throw err;
    }
  },

  async connect(deviceId: string, handlers: BleHandlers): Promise<BleConnection> {
    const device = picked.get(deviceId);
    if (!device?.gatt) throw new Error("Senzor nepodporuje požadovanou službu.");
    const server = await device.gatt.connect();
    const service = await server.getPrimaryService(HEART_RATE_SERVICE);
    const characteristic = await service.getCharacteristic(HEART_RATE_MEASUREMENT);

    let closed = false;
    const onValue = (event: Event) => {
      const target = event.target as WebCharacteristic | null;
      if (target?.value) handlers.onPacket(target.value);
    };
    const onGone = () => {
      device.removeEventListener("gattserverdisconnected", onGone);
      characteristic.removeEventListener("characteristicvaluechanged", onValue);
      if (!closed) handlers.onDisconnected();
    };
    characteristic.addEventListener("characteristicvaluechanged", onValue);
    device.addEventListener("gattserverdisconnected", onGone);
    await characteristic.startNotifications();

    return {
      disconnect() {
        closed = true;
        characteristic.removeEventListener("characteristicvaluechanged", onValue);
        device.removeEventListener("gattserverdisconnected", onGone);
        try {
          void characteristic.stopNotifications().catch(() => {});
        } catch {
          // already gone
        }
        if (device.gatt?.connected) device.gatt.disconnect();
      },
    };
  },
};
