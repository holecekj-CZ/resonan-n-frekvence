/**
 * Standard Bluetooth Low Energy Heart Rate Measurement (0x2A37) parser.
 * Polar H10 streams RR intervals in 1/1024 s units; a single BLE notification
 * packet frequently carries 1 to 4 RR intervals.
 */

export const HEART_RATE_SERVICE_UUID = 0x180d;
export const HEART_RATE_MEASUREMENT_CHAR_UUID = 0x2a37;

export interface ParsedHeartRatePacket {
  heartRateBpm: number;
  sensorContactDetected: boolean | null;
  rrIntervalsRaw1024: number[];
  rrIntervalsMs: number[];
}

export function rr1024ToMilliseconds(raw1024: number): number {
  return (raw1024 * 1000) / 1024;
}

export function millisecondsToRr1024(ms: number): number {
  return Math.round((ms * 1024) / 1000);
}

/**
 * Parses a BLE Heart Rate Measurement DataView according to Bluetooth GATT spec.
 */
export function parseHeartRateMeasurement(value: DataView): ParsedHeartRatePacket {
  if (value.byteLength < 2) {
    throw new Error("Neplatný BLE paket Heart Rate Measurement (příliš krátký).");
  }

  const flags = value.getUint8(0);
  const is16BitHr = (flags & 0x01) !== 0;
  const contactStatusBits = (flags >> 1) & 0x03;
  const sensorContactDetected =
    contactStatusBits === 2 ? false : contactStatusBits === 3 ? true : null;
  const energyExpendedPresent = (flags & 0x08) !== 0;
  const rrIntervalPresent = (flags & 0x10) !== 0;

  let offset = 1;
  let heartRateBpm: number;
  if (is16BitHr) {
    if (offset + 2 > value.byteLength) {
      throw new Error("Neúplná 16bitová hodnota tepové frekvence v BLE paketu.");
    }
    heartRateBpm = value.getUint16(offset, true);
    offset += 2;
  } else {
    heartRateBpm = value.getUint8(offset);
    offset += 1;
  }

  if (energyExpendedPresent) {
    offset += 2;
  }

  const rrIntervalsRaw1024: number[] = [];
  const rrIntervalsMs: number[] = [];

  if (rrIntervalPresent) {
    while (offset + 1 < value.byteLength) {
      const raw1024 = value.getUint16(offset, true);
      offset += 2;
      if (raw1024 > 0) {
        rrIntervalsRaw1024.push(raw1024);
        rrIntervalsMs.push(rr1024ToMilliseconds(raw1024));
      }
    }
  }

  return {
    heartRateBpm,
    sensorContactDetected,
    rrIntervalsRaw1024,
    rrIntervalsMs,
  };
}

/**
 * Reconstructs monotonic beat timestamps from a sequence of RR intervals in a packet.
 * Never assigns the BLE packet arrival time to every RR interval.
 *
 * When a previous beat timestamp exists and drift relative to arrival time is small
 * (no BLE dropout), timestamps advance strictly by each RR interval so inter-beat
 * spacing matches the physiological intervals. After a BLE gap (> 2.5 s jump),
 * the timeline anchors to the new arrival time minus trailing intervals.
 */
export function reconstructPacketTimestamps(
  rrIntervalsMs: number[],
  packetArrivalMs: number,
  lastReconstructedTimestampMs: number | null,
): { timestampsMs: number[]; hadTimelineGap: boolean } {
  if (rrIntervalsMs.length === 0) {
    return { timestampsMs: [], hadTimelineGap: false };
  }

  const totalPacketRrMs = rrIntervalsMs.reduce((sum, v) => sum + v, 0);

  if (lastReconstructedTimestampMs === null) {
    // Anchor last beat of first packet to packetArrivalMs and walk backward
    const firstEnd = packetArrivalMs - totalPacketRrMs;
    let cursor = firstEnd;
    const timestampsMs: number[] = [];
    for (const rr of rrIntervalsMs) {
      cursor += rr;
      timestampsMs.push(cursor);
    }
    return { timestampsMs, hadTimelineGap: false };
  }

  const projectedEnd = lastReconstructedTimestampMs + totalPacketRrMs;
  const driftMs = packetArrivalMs - projectedEnd;

  // If BLE dropped out and resumed significantly later, re-anchor to arrival clock
  if (driftMs > 2500) {
    const startCursor = packetArrivalMs - totalPacketRrMs;
    let cursor = startCursor;
    const timestampsMs: number[] = [];
    for (const rr of rrIntervalsMs) {
      cursor += rr;
      timestampsMs.push(cursor);
    }
    return { timestampsMs, hadTimelineGap: true };
  }

  // Normal streaming: advance strictly by RR intervals with gentle clock drift correction
  const gentleCorrectionPerBeat = Math.max(-15, Math.min(15, driftMs * 0.1)) / rrIntervalsMs.length;
  let cursor = lastReconstructedTimestampMs;
  const timestampsMs: number[] = [];
  for (const rr of rrIntervalsMs) {
    cursor += rr + gentleCorrectionPerBeat;
    timestampsMs.push(cursor);
  }
  return { timestampsMs, hadTimelineGap: false };
}