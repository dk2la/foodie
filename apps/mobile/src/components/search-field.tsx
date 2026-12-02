import Ionicons from "@expo/vector-icons/Ionicons";
import { useTranslation } from "react-i18next";
import { Pressable, TextInput, View } from "react-native";

/** The Recipe search box in a tab header: title or Product, with a clear button. */
export function SearchField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <View className="mx-4 mb-2 flex-row items-center gap-2 rounded-xl bg-neutral-100 px-3 dark:bg-neutral-900">
      <Ionicons name="search" size={18} color="#a3a3a3" />
      <TextInput
        className="flex-1 py-2.5 text-base text-black dark:text-white"
        placeholder={t("search.placeholder")}
        placeholderTextColor="#a3a3a3"
        value={value}
        onChangeText={onChange}
        returnKeyType="search"
        autoCorrect={false}
        clearButtonMode="never"
        accessibilityLabel={t("search.placeholder")}
      />
      {value ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("search.clear")}
          hitSlop={8}
          onPress={() => onChange("")}
        >
          <Ionicons name="close-circle" size={18} color="#a3a3a3" />
        </Pressable>
      ) : null}
    </View>
  );
}
