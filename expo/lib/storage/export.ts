import type { SessionRecord } from "@/lib/domain/types";

/**
 * Builds complete JSON export containing raw RR, cleaned NN, timestamps,
 * protocol snapshot, analysis results, artifacts, connection events, and metadata.
 */
export function buildSessionJsonExport(session: SessionRecord): string {
  const payload = {
    exportSchemaVersion: "1.1",
    exportedAt: new Date().toISOString(),
    metadata: {
      sessionId: session.id,
      dateTimeIso: session.dateTimeIso,
      durationSeconds: session.durationSeconds,
      status: session.status,
      deviceId: session.deviceId,
      deviceName: session.deviceName,
      deviceSource: session.deviceSource,
      isSimulated: session.isSimulated,
      softwareVersion: session.softwareVersion,
      notes: session.notes,
      scientificDisclaimer:
        "Kandidátní individuální rezonanční frekvence odhadnutá z HR/RR/HRV odpovědi. Bez kontinuálního měření krevního tlaku nejde o přímé měření baroreflexní citlivosti (BRS). Bez respiračního senzoru jsou dechové fáze odvozeny z paceru.",
    },
    protocolSnapshot: session.protocolSnapshot,
    analysisConfig: session.analysisConfig,
    evaluation: session.evaluation,
    epochs: session.epochs,
    rrIntervals: session.rrIntervals,
    artifactEvents: session.artifactEvents,
    connectionEvents: session.connectionEvents,
    phaseEvents: session.phaseEvents,
  };
  return JSON.stringify(payload, null, 2);
}

/** CSV of RR intervals with epoch context, raw and cleaned values, artifact flags and header metadata comments. */
export function buildSessionCsvExport(session: SessionRecord): string {
  const epochMap = new Map(session.epochs.map((e) => [e.id, e]));
  const lines: string[] = [
    `# session_id,${session.id}`,
    `# date_time,${session.dateTimeIso}`,
    `# status,${session.status}`,
    `# device,${session.deviceName} (${session.deviceSource})`,
    `# is_simulated,${session.isSimulated}`,
    `# software_version,${session.softwareVersion}`,
    `# protocol_name,${session.protocolSnapshot.name.replace(/,/g, ";")}`,
    `# candidate_resonance_bpm,${session.evaluation?.candidateFrequencyBpm ?? "N/A"}`,
    `# confidence,${session.evaluation?.confidence ?? "N/A"}`,
    "sequence_number,epoch_id,breathing_rate_bpm,phase_type,timestamp_ms,raw_rr_1024,rr_ms,cleaned_nn_ms,artifact_flag,artifact_type,correction_type,correction_reason,packet_batch_id,nn_split_count",
  ];

  for (const r of session.rrIntervals) {
    const ep = epochMap.get(r.epochId);
    const reason = (r.correctionReason ?? "").replace(/"/g, '""');
    lines.push(
      [
        r.sequenceNumber,
        r.epochId,
        ep ? ep.breathingRateBpm.toFixed(3) : "",
        r.phaseType,
        r.timestampMs.toFixed(2),
        r.rawRR1024,
        r.rrMilliseconds.toFixed(3),
        r.cleanedRR !== null ? r.cleanedRR.toFixed(3) : "",
        r.artifactFlag ? "true" : "false",
        r.artifactType ?? "",
        r.correctionType,
        `"${reason}"`,
        r.packetBatchId,
        r.splitCount ?? 1,
      ].join(","),
    );
  }

  return lines.join("\n");
}

export function exportFileName(session: SessionRecord, extension: "csv" | "json"): string {
  return `rezonance-hrv-${session.dateTimeIso.slice(0, 10)}-${session.id.slice(-6)}.${extension}`;
}
