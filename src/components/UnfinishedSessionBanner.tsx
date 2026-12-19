import { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { evaluateSessionResonance } from "@/lib/analysis/resonance";
import type { SessionRecord } from "@/lib/domain/types";
import {
  loadActiveSessionCheckpoint,
  saveActiveSessionCheckpoint,
  saveSession,
} from "@/lib/storage/store";

/** Offers to save a measurement that was cut off (closed tab, crash) so its raw RR data is not lost. */
export function UnfinishedSessionBanner({ onSaved }: { onSaved?: () => void }) {
  const [checkpoint, setCheckpoint] = useState<SessionRecord | null>(null);

  useEffect(() => {
    setCheckpoint(loadActiveSessionCheckpoint());
  }, []);

  if (!checkpoint) return null;

  const handleRecover = () => {
    const { updatedRR, artifactEvents, evaluation } = evaluateSessionResonance(checkpoint);
    saveSession({
      ...checkpoint,
      status: "interrupted",
      rrIntervals: updatedRR,
      artifactEvents,
      evaluation,
    });
    saveActiveSessionCheckpoint(null);
    setCheckpoint(null);
    onSaved?.();
    toast.success("Přerušená relace byla bezpečně uložena a vyhodnocena.");
  };

  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-signal-warn/50 bg-signal-simulated/40 p-4">
      <div className="flex items-start gap-3">
        <AlertTriangle className="h-5 w-5 text-signal-warn shrink-0 mt-0.5" />
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground">
            Nalezena nedokončená relace z {new Date(checkpoint.dateTimeIso).toLocaleString("cs-CZ")}
          </p>
          <p className="text-xs text-muted-foreground">
            Zaznamenáno {checkpoint.rrIntervals.length} surových RR intervalů. Můžete ji uložit a
            vyhodnotit bez ztráty dat.
          </p>
        </div>
      </div>
      <div className="flex gap-2">
        <Button size="sm" onClick={handleRecover}>
          Uložit a vyhodnotit
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            saveActiveSessionCheckpoint(null);
            setCheckpoint(null);
          }}
        >
          Zahodit
        </Button>
      </div>
    </div>
  );
}
