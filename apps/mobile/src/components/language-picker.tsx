import { useTranslation } from "react-i18next";
import { Pressable, Text, View } from "react-native";
import { LANGUAGES } from "@/i18n/languages";
import { useChangeLanguage } from "@/i18n/user-language";

export function LanguagePicker() {
  const { t, i18n } = useTranslation();
  const changeLanguage = useChangeLanguage();

  return (
    <View className="w-full max-w-sm gap-2">
      <Text className="text-sm font-medium uppercase text-neutral-500">
        {t("profile.language")}
      </Text>
      <View className="flex-row flex-wrap gap-2">
        {LANGUAGES.map(({ code, name }) => {
          const selected = i18n.language === code;
          return (
            <Pressable
              key={code}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              onPress={() => changeLanguage(code)}
              className={`rounded-full border px-3 py-1.5 ${
                selected
                  ? "border-black bg-black dark:border-white dark:bg-white"
                  : "border-neutral-300 dark:border-neutral-700"
              }`}
            >
              <Text
                className={selected ? "text-white dark:text-black" : "text-black dark:text-white"}
              >
                {name}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
