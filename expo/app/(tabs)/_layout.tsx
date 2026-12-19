import { NativeTabs } from "expo-router/native-tabs";

import { usePlatformTabsOptions } from "@/components/native";
import { accent, accentDark, accentTint, accentTintDark, tabs } from "@/lib/tabs";
import { useAppColorScheme } from "@/lib/theme";

export default function TabsLayout() {
  const platform = usePlatformTabsOptions();
  const dark = useAppColorScheme() === "dark";
  return (
    <NativeTabs
      {...platform}
      tintColor={dark ? accentDark : accent}
      indicatorColor={dark ? accentTintDark : accentTint}
      labelVisibilityMode="labeled"
    >
      {tabs.map((tab) => (
        <NativeTabs.Trigger key={tab.name} name={tab.name}>
          <NativeTabs.Trigger.Icon sf={tab.sf} md={tab.md} />
          <NativeTabs.Trigger.Label>{tab.title}</NativeTabs.Trigger.Label>
        </NativeTabs.Trigger>
      ))}
    </NativeTabs>
  );
}
