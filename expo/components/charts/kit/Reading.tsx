import { StyleSheet, Text, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from "react-native";

export type ReadingProps = {
  /** The statistic: "Daily average", "Total", "Range". */
  label?: string;
  /** The formatted value; digit runs set large, word runs ("h", "min") set small, on one baseline. */
  value: string;
  unit?: string;
  /** The period or the selected point's date. */
  detail?: string;
  /** Everything above as one VoiceOver phrase, units spelled out. */
  spoken: string;
  ink: string;
  secondary: string;
  style?: StyleProp<ViewStyle>;
  /** Kept for its height while a callout stands in for it; hidden from VoiceOver. */
  hidden?: boolean;
  onLayout?: (e: LayoutChangeEvent) => void;
};

const RUN = /(\d[\d.,:]*(?:\s?[–-]\s?\d[\d.,:]*)?)|([^\d]+)/g;

/** Health's reading block: statistic, value with its unit on one baseline, then the period. */
export function Reading({ label, value, unit, detail, spoken, ink, secondary, style, hidden, onLayout }: ReadingProps) {
  const text = unit ? `${value} ${unit}` : value;
  const runs = [...text.matchAll(RUN)].map((m) => ({ big: !!m[1], s: m[0] }));
  return (
    <View
      style={style}
      onLayout={onLayout}
      accessible={!hidden}
      accessibilityElementsHidden={hidden}
      importantForAccessibility={hidden ? "no-hide-descendants" : "auto"}
      accessibilityRole="text"
      accessibilityLabel={spoken}
    >
      {label ? (
        <Text style={[styles.label, { color: secondary }]} maxFontSizeMultiplier={1.6} numberOfLines={1}>
          {label}
        </Text>
      ) : null}
      <Text style={[styles.value, { color: ink }]} maxFontSizeMultiplier={1.5} numberOfLines={1} adjustsFontSizeToFit>
        {runs.map((r, i) =>
          r.big ? (
            r.s
          ) : (
            <Text key={i} style={[styles.unit, { color: secondary }]}>
              {r.s}
            </Text>
          ),
        )}
      </Text>
      {detail ? (
        <Text style={[styles.detail, { color: secondary }]} maxFontSizeMultiplier={1.6} numberOfLines={1}>
          {detail}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: 15, lineHeight: 20, fontWeight: "600" },
  value: { fontSize: 34, lineHeight: 41, fontWeight: "700", fontVariant: ["tabular-nums"], letterSpacing: 0.2 },
  unit: { fontSize: 22, fontWeight: "600", letterSpacing: 0 },
  detail: { fontSize: 15, lineHeight: 20 },
});
