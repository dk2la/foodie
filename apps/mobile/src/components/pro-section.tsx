import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Pressable, Text, View } from "react-native";
import { requirePro, restorePro } from "@/lib/pro";
import { useIsPro } from "@/lib/use-me";

/** Pro in Profile: status, "Get Pro" and "Restore purchases" (brings Pro to a new device). */
export function ProSection() {
  const { t } = useTranslation();
  const isPro = useIsPro();
  const restore = useMutation({ mutationFn: restorePro });

  const message = restore.isPending
    ? t("pro.restoring")
    : restore.isError
      ? t("pro.restoreFailed")
      : restore.data === "pro"
        ? t("pro.restored")
        : restore.data === "nothing"
          ? t("pro.nothingToRestore")
          : restore.data === "unavailable"
            ? t("pro.unavailable")
            : null;

  return (
    <View className="w-full max-w-sm gap-2">
      <Text className="text-base text-black dark:text-white">
        {isPro ? t("pro.active") : t("pro.inactive")}
      </Text>
      <View className="flex-row flex-wrap gap-2">
        {!isPro && (
          <Pressable
            accessibilityRole="button"
            onPress={() => void requirePro("profile")}
            className="rounded-full border border-black bg-black px-3 py-1.5 dark:border-white dark:bg-white"
          >
            <Text className="text-white dark:text-black">{t("pro.getPro")}</Text>
          </Pressable>
        )}
        <Pressable
          accessibilityRole="button"
          disabled={restore.isPending}
          onPress={() => restore.mutate()}
          className="rounded-full border border-neutral-300 px-3 py-1.5 dark:border-neutral-700"
        >
          <Text className="text-black dark:text-white">{t("pro.restore")}</Text>
        </Pressable>
      </View>
      {message && <Text className="text-sm text-neutral-600 dark:text-neutral-400">{message}</Text>}
    </View>
  );
}
