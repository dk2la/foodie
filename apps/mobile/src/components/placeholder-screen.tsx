import type { ReactNode } from "react";
import { Text, View } from "react-native";

export function PlaceholderScreen({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <View className="flex-1 items-center justify-center gap-2 bg-white p-6 dark:bg-black">
      <Text className="text-2xl font-semibold text-black dark:text-white">{title}</Text>
      {children}
    </View>
  );
}
