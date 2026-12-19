import type { ReactNode } from "react";
import { Platform, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useTabBarClearance } from "@/components/floating-tab-bar";
import { Text } from "@/components/ui/Text";
import { readable } from "@/lib/layout";
import { space } from "@/lib/theme";

/** A tab's scrolling screen: the title on the ground, content in one readable column, clear of the tab bar. */
export function TabScreen({ title, children, footer }: { title: string; children: ReactNode; footer?: ReactNode }) {
  const insets = useSafeAreaInsets();
  const clearance = useTabBarClearance();
  // iOS insets a tab's first scroll view itself; Android and the browser need the top inset by hand.
  const top = Platform.OS === "ios" ? 0 : insets.top;
  return (
    <View className="flex-1 bg-background">
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingTop: top + space.inset, paddingBottom: clearance + space.group }}
      >
        <View style={readable}>
          <Text accessibilityRole="header" className="px-margin text-[34px] font-bold leading-[41px] text-foreground">
            {title}
          </Text>
        </View>
        {children}
      </ScrollView>
      {footer}
    </View>
  );
}

/** Content inside the page margins; the strip and other full-bleed bands stay outside it. */
export function Column({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <View style={readable} className={className}>
      <View className="px-margin">{children}</View>
    </View>
  );
}

export function SectionTitle({ children }: { children: string }) {
  return (
    <Text accessibilityRole="header" className="mb-item mt-group text-[22px] font-bold leading-[28px] text-foreground">
      {children}
    </Text>
  );
}
