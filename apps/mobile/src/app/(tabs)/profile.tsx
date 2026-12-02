import { useTranslation } from "react-i18next";
import { Text } from "react-native";
import { LanguagePicker } from "@/components/language-picker";
import { PlaceholderScreen } from "@/components/placeholder-screen";
import { useApiHealth } from "@/lib/use-api-health";

export default function ProfileScreen() {
  const { t } = useTranslation();
  const health = useApiHealth();
  const status = health.isPending
    ? t("profile.apiChecking")
    : health.isError
      ? t("profile.apiUnreachable")
      : health.data.status;

  return (
    <PlaceholderScreen title={t("tabs.profile")}>
      <Text className="text-base text-neutral-600 dark:text-neutral-400">
        {t("profile.apiStatus", { status })}
      </Text>
      <LanguagePicker />
    </PlaceholderScreen>
  );
}
