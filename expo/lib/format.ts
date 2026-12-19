/** Czech number formatting: decimal comma. */
export function cz(value: number, digits = 0): string {
  return value.toFixed(digits).replace(".", ",");
}

export function formatDateTimeCs(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getDate()}. ${d.getMonth() + 1}. ${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatDateCs(iso: string): string {
  const d = new Date(iso);
  return `${d.getDate()}. ${d.getMonth() + 1}.`;
}

/** Accepts what people type: a decimal comma or dot, spaces, a unit after the figure. */
export function parseNumberCs(text: string): number {
  const match = text.replace(/\s/g, "").replace(",", ".").match(/-?\d+(\.\d+)?/);
  return match ? Number(match[0]) : Number.NaN;
}

export function confidenceLabelCs(confidence: string | null | undefined): string {
  switch (confidence) {
    case "high":
      return "vysoká";
    case "medium":
      return "střední";
    case "low":
      return "nízká";
    default:
      return "nedostatečná";
  }
}
