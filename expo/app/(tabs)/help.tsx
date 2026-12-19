import { SymbolView } from "expo-symbols";
import { useState } from "react";
import { Platform, Pressable, ScrollView, View } from "react-native";

import { Column, TabScreen } from "@/components/app/Screen";
import { Text } from "@/components/ui/Text";
import { helpTopics, type HelpBlock } from "@/lib/helpContent";
import { symbolProps } from "@/lib/symbols";
import { useThemeColors } from "@/lib/theme";

const MONO = Platform.select({ ios: "Menlo", android: "monospace", default: "monospace" });

function Block({ block }: { block: HelpBlock }) {
  switch (block.kind) {
    case "h":
      return (
        <Text accessibilityRole="header" className="mt-stack text-[17px] font-semibold leading-[22px] text-foreground">
          {block.text}
        </Text>
      );
    case "p":
      return <Text className="text-[17px] leading-[24px] text-foreground">{block.text}</Text>;
    case "list":
      return (
        <View className="gap-stack">
          {block.items.map((item, i) => (
            <View key={i} className="flex-row gap-stack">
              <Text className="text-[17px] leading-[24px] text-muted-foreground" style={{ minWidth: 18 }}>
                {block.ordered ? `${i + 1}.` : "•"}
              </Text>
              <Text className="flex-1 text-[17px] leading-[24px] text-foreground">{item}</Text>
            </View>
          ))}
        </View>
      );
    case "formula":
      return (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} className="rounded-control bg-card">
          <Text className="p-item text-[13px] leading-[19px] text-foreground" style={{ fontFamily: MONO }}>
            {block.text}
          </Text>
        </ScrollView>
      );
  }
}

export default function HelpScreen() {
  const c = useThemeColors();
  const [open, setOpen] = useState<Record<string, boolean>>({ purpose: true });

  return (
    <TabScreen title="Nápověda">
      <Column>
        <View className="mt-inset">
          {helpTopics.map((topic, i) => {
            const isOpen = open[topic.id] === true;
            return (
              <View key={topic.id}>
                {i > 0 ? <View className="h-hairline bg-border" /> : null}
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: isOpen }}
                  onPress={() => setOpen((prev) => ({ ...prev, [topic.id]: !isOpen }))}
                  className="min-h-[56px] flex-row items-center gap-item py-stack active:opacity-60"
                >
                  <Text className="flex-1 text-[17px] font-semibold leading-[22px] text-foreground">{topic.title}</Text>
                  <SymbolView {...symbolProps(isOpen ? "chevron.up" : "chevron.down")} size={20} tintColor={c.mutedForeground} />
                </Pressable>
                {isOpen ? (
                  <View className="gap-item pb-inset">
                    {topic.blocks.map((block, j) => (
                      <Block key={j} block={block} />
                    ))}
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>
      </Column>
    </TabScreen>
  );
}
