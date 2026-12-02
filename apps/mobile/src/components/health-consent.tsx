import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { useGiveConsent } from "@/lib/use-health-profile";
import { ErrorText } from "./form";
import { Button } from "./form-fields";

/**
 * Asks for consent to process health data (ADR 0018). Once given, the Health Profile
 * query holds the new consent, so the caller re-renders with the form.
 */
export function HealthConsent({
  outdated,
  declineLabel,
  onDecline,
}: {
  /** The User consented to an older consent text. */
  outdated: boolean;
  declineLabel: string;
  onDecline: () => void;
}) {
  const { t } = useTranslation();
  const giveConsent = useGiveConsent();

  return (
    <View className="gap-4">
      {outdated && (
        <Text className="text-base font-medium text-black dark:text-white">
          {t("health.consentNewVersion")}
        </Text>
      )}
      <Text className="text-base leading-6 text-black dark:text-white">
        {t("health.consentText")}
      </Text>
      <Button
        title={t("health.consentAgree")}
        disabled={giveConsent.isPending}
        onPress={() => giveConsent.mutate(undefined)}
      />
      {giveConsent.isError && <ErrorText>{t("health.saveFailed")}</ErrorText>}
      <Button variant="secondary" title={declineLabel} onPress={onDecline} />
    </View>
  );
}
