export interface FoundDevice {
  id: string;
  name: string;
  rssi: number | null;
}

export interface BleConnection {
  disconnect(): void;
}

export interface BleHandlers {
  onPacket(value: DataView): void;
  /** The link dropped without `disconnect()` being called. */
  onDisconnected(): void;
}

export interface BleAdapter {
  /** A plain-language reason Bluetooth cannot be used here, or null when it can. */
  unavailableReason(): string | null;
  /** True where the system shows its own device chooser (a browser); false where the app lists found sensors. */
  usesSystemPicker: boolean;
  /** Asks for the Bluetooth permission. Resolves false when the person refuses. */
  ensurePermission(): Promise<boolean>;
  /** Lists nearby heart-rate sensors until the returned function is called. */
  scan(onFound: (device: FoundDevice) => void, onError: (message: string) => void): () => void;
  /** Opens the system chooser; resolves null when the person closes it. */
  pick(): Promise<FoundDevice | null>;
  connect(deviceId: string, handlers: BleHandlers): Promise<BleConnection>;
}
