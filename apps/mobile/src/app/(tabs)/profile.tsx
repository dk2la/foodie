import { Link } from "expo-router";
import { useTranslation } from "react-i18next";
import { Text } from "react-native";
import { DailyTargetsCard } from "@/components/daily-targets-card";
import { DeleteAccountButton } from "@/components/delete-account-button";
import { LanguagePicker } from "@/components/language-picker";
import { LinkAccount } from "@/components/link-account";
import { PlaceholderScreen } from "@/components/placeholder-screen";
import { ProSection } from "@/components/pro-section";
import { SiteLinks } from "@/components/site-links";
import { useApiHealth } from "@/lib/use-api-health";
import { useMe } from "@/lib/use-me";

export default function ProfileScreen() {
  const { t } = useTranslation();
  const health = useApiHealth();
  const me = useMe();
  const status = health.isPending
    ? t("profile.apiChecking")
    : health.isError
      ? t("profile.apiUnreachable")
      : health.data.status;
  const who = me.isPending
    ? t("profile.signingIn")
    : me.isError
      ? t("profile.notSignedIn")
      : me.data.user.isGuest
        ? t("profile.guest")
        : t("profile.signedIn");

  return (
    <PlaceholderScreen title={t("tabs.profile")}>
      <Text className="text-base text-black dark:text-white">{who}</Text>
      <Text className="text-base text-neutral-600 dark:text-neutral-400">
        {t("profile.apiStatus", { status })}
      </Text>
      {me.data?.user.isGuest && <LinkAccount />}
      <ProSection />
      <Link
        href="/health-profile"
        className="text-base font-medium text-black underline dark:text-white"
      >
        {t("health.profileLink")}
      </Link>
      <Link
        href="/notifications"
        className="text-base font-medium text-black underline dark:text-white"
      >
        {t("notificationSettings.title")}
      </Link>
      <DailyTargetsCard />
      <LanguagePicker />
      <DeleteAccountButton />
      <SiteLinks />
    </PlaceholderScreen>
  );
}
