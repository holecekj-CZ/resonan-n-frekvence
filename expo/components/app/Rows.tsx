import { SymbolView } from "expo-symbols";
import type { SFSymbol } from "expo-symbols";
import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { Text } from "@/components/ui/Text";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";
import { cn } from "@/lib/utils";

/** Rows of one list: a hairline between touching rows, none after the last. */
export function RowGroup({ children }: { children: ReactNode[] | ReactNode }) {
  const rows = (Array.isArray(children) ? children.flat() : [children]).filter(Boolean);
  return (
    <View>
      {rows.map((row, i) => (
        <View key={i}>
          {i > 0 ? <View className="h-hairline bg-border" /> : null}
          {row}
        </View>
      ))}
    </View>
  );
}

/** A label with its reading at the trailing edge. */
export function ValueRow({ label, value, tone }: { label: string; value: string; tone?: "default" | "warn" | "bad" }) {
  return (
    <View className="min-h-[48px] flex-row items-center justify-between gap-item py-stack">
      <Text className="flex-1 text-[17px] leading-[22px] text-foreground">{label}</Text>
      <Text
        className={cn(
          "text-[17px] font-semibold leading-[22px] text-foreground",
          tone === "bad" && "text-destructive",
          tone === "warn" && "text-muted-foreground",
        )}
        style={{ fontVariant: ["tabular-nums"] }}
      >
        {value}
      </Text>
    </View>
  );
}

/** A whole row that is pressed: a title, an optional second line, and a mark at the trailing edge. */
export function PressRow({
  title,
  detail,
  icon,
  selected,
  onPress,
  accessibilityLabel,
  trailing,
}: {
  title: string;
  detail?: string;
  icon?: SFSymbol;
  selected?: boolean;
  onPress: () => void;
  accessibilityLabel?: string;
  trailing?: ReactNode;
}) {
  const c = useThemeColors();
  return (
    <View className="flex-row items-center">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={selected === undefined ? undefined : { selected }}
        onPress={onPress}
        className="min-h-[56px] flex-1 flex-row items-center gap-item py-stack active:opacity-60"
      >
        <View className="flex-1">
          <Text className="text-[17px] font-semibold leading-[22px] text-foreground">{title}</Text>
          {detail ? <Text className="text-[15px] leading-[20px] text-muted-foreground">{detail}</Text> : null}
        </View>
        {icon ? <SymbolView {...symbolProps(icon)} size={22} tintColor={selected === false ? c.border : c.primary} /> : null}
      </Pressable>
      {trailing}
    </View>
  );
}

/** A small icon button with a full 44 pt target. */
export function IconButton({
  icon,
  label,
  onPress,
  disabled,
  destructive,
}: {
  icon: SFSymbol;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  destructive?: boolean;
}) {
  const c = useThemeColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      className={cn("min-h-[44px] min-w-[44px] items-center justify-center active:opacity-50", disabled && "opacity-30")}
    >
      <SymbolView {...symbolProps(icon)} size={22} tintColor={destructive ? c.destructive : c.mutedForeground} />
    </Pressable>
  );
}

/** One reading among a few that sit together as a group: the figure with its unit, the name beneath. */
export function Reading({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <View className="flex-1" accessible accessibilityLabel={`${label}: ${value} ${unit ?? ""}`}>
      <View className="flex-row items-baseline gap-inline">
        <Text className="text-[28px] font-bold leading-[34px] text-foreground" style={{ fontVariant: ["tabular-nums"] }}>
          {value}
        </Text>
        {unit ? <Text className="text-[15px] leading-[20px] text-muted-foreground">{unit}</Text> : null}
      </View>
      <Text className="text-[13px] leading-[18px] text-muted-foreground">{label}</Text>
    </View>
  );
}

export function Note({ children, tone }: { children: ReactNode; tone?: "default" | "bad" }) {
  return (
    <Text className={cn("text-[15px] leading-[20px] text-muted-foreground", tone === "bad" && "text-destructive")}>
      {children}
    </Text>
  );
}
