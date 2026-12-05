import { useTranslation } from "react-i18next";
import { Alert, Pressable, Text } from "react-native";
import { useDeleteAccount } from "@/lib/use-delete-account";

/** Deletes the account after an explicit confirmation; the app then continues as a new Guest. */
export function DeleteAccountButton() {
  const { t } = useTranslation();
  const deleteAccount = useDeleteAccount();

  const confirm = () =>
    Alert.alert(t("profile.deleteAccountTitle"), t("profile.deleteAccountMessage"), [
      { text: t("profile.cancel"), style: "cancel" },
      {
        text: t("profile.deleteAccountConfirm"),
        style: "destructive",
        onPress: () =>
          deleteAccount.mutate(undefined, {
            onError: () => Alert.alert(t("profile.deleteAccountFailed")),
          }),
      },
    ]);

  return (
    <Pressable
      accessibilityRole="button"
      disabled={deleteAccount.isPending}
      onPress={confirm}
      className="mt-6 rounded-full border border-red-600 px-4 py-2"
    >
      <Text className="text-base text-red-600">
        {deleteAccount.isPending ? t("profile.deletingAccount") : t("profile.deleteAccount")}
      </Text>
    </Pressable>
  );
}
