import { onlineManager } from "@tanstack/react-query";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, Alert, Pressable, Text, View } from "react-native";
import { Button } from "@/components/form-fields";
import { RecipeForm } from "@/components/recipe-form";
import { draftToForm } from "@/lib/import-draft";
import { useConfirmImportDraft, useDiscardImportDraft, useImportDraft } from "@/lib/imports";

/**
 * Reviews an Import Draft in the Recipe form: unmatched Ingredients are highlighted to fix
 * with the Product autocomplete. Confirming creates the Personal Recipe; discarding deletes
 * the draft. Until then it stays in the list of drafts.
 */
export default function ImportDraftScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const draft = useImportDraft(id);
  const confirm = useConfirmImportDraft(id);
  const discard = useDiscardImportDraft(id);
  const [offline, setOffline] = useState(false);
  const form = useMemo(() => (draft.data ? draftToForm(draft.data) : null), [draft.data]);

  function online(): boolean {
    const isOnline = onlineManager.isOnline();
    setOffline(!isOnline);
    return isOnline;
  }

  const confirmDiscard = () =>
    Alert.alert(t("importDraft.discardTitle"), t("importDraft.discardMessage"), [
      { text: t("recipeEdit.cancel"), style: "cancel" },
      {
        text: t("importDraft.discardConfirm"),
        style: "destructive",
        onPress: () => {
          if (!online()) return;
          discard.mutate(undefined, {
            onSuccess: () => router.back(),
            onError: () => Alert.alert(t("importDraft.discardFailed")),
          });
        },
      },
    ]);

  return (
    <>
      <Stack.Screen options={{ headerShown: true, title: t("importDraft.title") }} />
      {draft.isPending ? (
        <View className="flex-1 items-center justify-center bg-white dark:bg-black">
          <ActivityIndicator />
        </View>
      ) : draft.isError || !form ? (
        <View className="flex-1 items-center justify-center gap-3 bg-white p-6 dark:bg-black">
          <Text className="text-base text-black dark:text-white">{t("importDraft.notFound")}</Text>
          <Button variant="secondary" title={t("recipes.retry")} onPress={() => draft.refetch()} />
        </View>
      ) : (
        <RecipeForm
          initial={form.input}
          sourceLines={form.lines}
          submitTitle={t("importDraft.confirm")}
          saving={confirm.isPending}
          saveFailed={confirm.isError}
          header={
            <Text className="text-sm text-neutral-500" numberOfLines={1}>
              {draft.data.source.url
                ? t("importDraft.from", { url: draft.data.source.url })
                : t("importDraft.fromText")}
            </Text>
          }
          onSubmit={(input) => {
            if (!online()) return;
            confirm.mutate(input, {
              onSuccess: (recipe) =>
                router.replace({ pathname: "/recipes/[id]", params: { id: recipe.id } }),
            });
          }}
          footer={
            <>
              {offline ? (
                <Text className="text-base text-neutral-500">{t("import.problem.offline")}</Text>
              ) : null}
              <Pressable
                accessibilityRole="button"
                disabled={discard.isPending}
                onPress={confirmDiscard}
                className="mt-4 items-center rounded-full border border-red-600 px-4 py-3"
              >
                <Text className="text-base font-medium text-red-600">
                  {discard.isPending ? t("importDraft.discarding") : t("importDraft.discard")}
                </Text>
              </Pressable>
            </>
          }
        />
      )}
    </>
  );
}
