import type { RRIntervalRecord } from "@/lib/domain/types";
import type { TimedNNPoint } from "./spectral";

/**
 * Turns processed RR records into the beat series every analysis step reads.
 * A rebuilt missed beat (`splitCount`) becomes that many beats spread evenly back from
 * the record's timestamp, so the series keeps both the real duration and the beat count.
 * Excluded records are left out.
 */
export function expandCleanBeats(records: RRIntervalRecord[]): TimedNNPoint[] {
  const beats: TimedNNPoint[] = [];
  for (const r of records) {
    if (r.cleanedRR === null || r.cleanedRR <= 0) continue;
    const count = Math.max(1, Math.round(r.splitCount ?? 1));
    for (let j = 0; j < count; j++) {
      beats.push({
        timeSec: (r.timestampMs - (count - 1 - j) * r.cleanedRR) / 1000,
        rrMs: r.cleanedRR,
      });
    }
  }
  return beats;
}

/** Centered moving average whose window shrinks at the edges instead of padding. */
export function movingAverage(values: number[], windowSize: number): number[] {
  const half = Math.max(0, Math.floor(windowSize / 2));
  if (half === 0) return [...values];
  const out: number[] = new Array(values.length);
  for (let i = 0; i < values.length; i++) {
    const from = Math.max(0, i - half);
    const to = Math.min(values.length - 1, i + half);
    let sum = 0;
    for (let j = from; j <= to; j++) sum += values[j] ?? 0;
    out[i] = sum / (to - from + 1);
  }
  return out;
}
