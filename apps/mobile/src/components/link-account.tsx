import { useQueryClient } from "@tanstack/react-query";
import * as AppleAuthentication from "expo-apple-authentication";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Pressable, Text, TextInput, View } from "react-native";
import type { Identity } from "@/lib/account-linking";
import { accountLinking } from "@/lib/api";
import {
  isAppleAvailable,
  isGoogleConfigured,
  signInWithApple,
  signInWithGoogle,
} from "@/lib/native-sign-in";

/**
 * Profile section for a Guest: link Apple, Google or email to keep their data and get it back on
 * another device. If the sign-in already belongs to another User, the person chooses whether to
 * switch to it; nothing is ever merged.
 */
export function LinkAccount() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [appleAvailable, setAppleAvailable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    isAppleAvailable().then(setAppleAvailable, () => setAppleAvailable(false));
  }, []);

  /** Asks whether to leave this Guest for the User the sign-in belongs to. */
  function confirmSwitch(): Promise<boolean> {
    return new Promise((resolve) => {
      Alert.alert(t("link.taken.title"), t("link.taken.message"), [
        { text: t("link.taken.cancel"), style: "cancel", onPress: () => resolve(false) },
        { text: t("link.taken.switch"), style: "destructive", onPress: () => resolve(true) },
      ]);
    });
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setMessage(null);
    try {
      await action();
    } catch {
      setMessage(t("link.failed"));
    } finally {
      setBusy(false);
    }
  }

  /** The User may have changed (switch), so everything cached belongs to someone else. */
  const reload = () => queryClient.resetQueries();

  const linkIdentity = (signIn: () => Promise<Identity | null>) =>
    run(async () => {
      const identity = await signIn();
      if (!identity) return;
      const result = await accountLinking.linkIdentity(identity);
      if (result === "belongs-to-another-user") {
        if (!(await confirmSwitch())) return;
        await accountLinking.switchToIdentity(identity);
      }
      await reload();
    });

  const sendCode = () =>
    run(async () => {
      await accountLinking.sendEmailCode(email.trim());
      setCodeSent(true);
    });

  const linkEmail = () =>
    run(async () => {
      const address = email.trim();
      const result = await accountLinking.linkEmail(address, code.trim());
      if (result === "invalid-code") {
        setMessage(t("link.invalidCode"));
        return;
      }
      if (result === "belongs-to-another-user") {
        if (!(await confirmSwitch())) return;
        await accountLinking.switchToEmail(address, code.trim());
      }
      await reload();
    });

  return (
    <View className="w-full max-w-sm gap-3">
      <Text className="text-sm font-medium uppercase text-neutral-500">{t("link.title")}</Text>
      <Text className="text-sm text-neutral-600 dark:text-neutral-400">{t("link.why")}</Text>

      {appleAvailable && (
        <AppleAuthentication.AppleAuthenticationButton
          buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
          buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
          cornerRadius={8}
          style={{ height: 44 }}
          onPress={() => !busy && linkIdentity(signInWithApple)}
        />
      )}
      {isGoogleConfigured && (
        <Button
          label={t("link.google")}
          disabled={busy}
          onPress={() => linkIdentity(signInWithGoogle)}
        />
      )}

      <TextInput
        className="rounded-lg border border-neutral-300 px-3 py-2 text-black dark:border-neutral-700 dark:text-white"
        placeholder={t("link.emailPlaceholder")}
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        value={email}
        onChangeText={(value) => {
          setEmail(value);
          setCodeSent(false);
        }}
      />
      {codeSent ? (
        <>
          <Text className="text-sm text-neutral-600 dark:text-neutral-400">
            {t("link.codeSent", { email: email.trim() })}
          </Text>
          <TextInput
            className="rounded-lg border border-neutral-300 px-3 py-2 text-black dark:border-neutral-700 dark:text-white"
            placeholder={t("link.codePlaceholder")}
            autoComplete="one-time-code"
            keyboardType="number-pad"
            value={code}
            onChangeText={setCode}
          />
          <Button label={t("link.linkEmail")} disabled={busy || !code.trim()} onPress={linkEmail} />
        </>
      ) : (
        <Button
          label={t("link.sendCode")}
          disabled={busy || !email.includes("@")}
          onPress={sendCode}
        />
      )}

      {message && <Text className="text-sm text-red-600">{message}</Text>}
    </View>
  );
}

function Button({
  label,
  disabled,
  onPress,
}: {
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      className={`items-center rounded-lg border border-black px-4 py-2.5 dark:border-white ${
        disabled ? "opacity-40" : ""
      }`}
    >
      <Text className="font-medium text-black dark:text-white">{label}</Text>
    </Pressable>
  );
}
