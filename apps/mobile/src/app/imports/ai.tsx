import { onlineManager } from "@tanstack/react-query";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, ScrollView, Text, TextInput, View } from "react-native";
import { Button } from "@/components/form-fields";
import { aiErrorMessageKey } from "@/lib/ai-errors";
import { importJobFailureKey } from "@/lib/import-draft";
import { useImportJob, useStartAiImport } from "@/lib/imports";
import { requireAiImport } from "@/lib/pro";
import { askForImportNotifications } from "@/lib/push-notifier";
import { useTrialImportsLeft } from "@/lib/use-me";

const MAX_TEXT = 20_000;

/**
 * AI Import from pasted text (Pro, or one of 5 Trial Imports): the user pastes a recipe (a post, a chat answer, notes), a
 * model writes it in the UI language as an Import Draft, and the draft opens for review like a
 * Site Import draft. Opened with the `url` an import couldn't read (a page without recipe
 * markup, or a video, `from: "video"`), the user is asked to paste the page's text or the
 * video's description, and the link becomes the Recipe's Source. Opened with `text` shared
 * from another app (ADR 0054), the text is prefilled for the user to send. Needs a connection.
 */
export default function AiImportScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const {
    url,
    from,
    text: shared,
  } = useLocalSearchParams<{ url?: string; from?: "video"; text?: string }>();
  const [text, setText] = useState(shared ?? "");
  const [offline, setOffline] = useState(false);
  const [jobId, setJobId] = useState<string | null>(null);
  const startImport = useStartAiImport();
  const job = useImportJob(jobId);
  const trialImportsLeft = useTrialImportsLeft();

  const draftId = job.data?.status === "ready" ? job.data.draftId : null;
  useEffect(() => {
    if (draftId) router.replace({ pathname: "/imports/drafts/[id]", params: { id: draftId } });
  }, [draftId, router]);

  async function start() {
    if (!onlineManager.isOnline()) return setOffline(true);
    setOffline(false);
    // Pro or a Trial Import left; otherwise the paywall.
    if (!(await requireAiImport())) return;
    startImport.mutate(
      { text: text.trim(), sourceUrl: url || undefined },
      {
        onSuccess: (started) => {
          setJobId(started.id);
          // The user may leave while it runs: offer a push for when it is done (ADR 0057).
          void askForImportNotifications();
        },
      },
    );
  }

  const processing =
    startImport.isPending ||
    (jobId !== null && (job.data === undefined || job.data.status === "processing"));
  const failure =
    job.data?.status === "failed"
      ? t(importJobFailureKey(job.data.error))
      : job.data?.status === "ready" && !job.data.draftId
        ? t("import.ai.failed")
        : startImport.isError
          ? t(aiErrorMessageKey(startImport.error, "import.ai.failed"))
          : job.isError
            ? t("import.ai.failed")
            : null;

  return (
    <>
      <Stack.Screen options={{ headerShown: true, title: t("import.ai.title") }} />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        className="flex-1 bg-white dark:bg-black"
        contentContainerClassName="gap-4 p-4"
      >
        <Text className="text-base text-neutral-600 dark:text-neutral-400">
          {shared
            ? t("import.shared")
            : url
              ? t(from === "video" ? "import.ai.introFromVideo" : "import.ai.introFromPage")
              : t("import.ai.intro")}
        </Text>
        {url ? (
          <Text className="text-sm text-neutral-500" numberOfLines={1}>
            {url}
          </Text>
        ) : null}
        {trialImportsLeft !== null ? (
          <Text className="text-sm text-neutral-500">
            {trialImportsLeft > 0
              ? t("import.ai.trialsLeft", { count: trialImportsLeft })
              : t("import.ai.trialsOver")}
          </Text>
        ) : null}
        <TextInput
          multiline
          editable={!processing}
          maxLength={MAX_TEXT}
          placeholder={t("import.ai.placeholder")}
          placeholderTextColor="#a3a3a3"
          textAlignVertical="top"
          accessibilityLabel={t("import.ai.textLabel")}
          className="min-h-48 rounded-xl border border-neutral-300 px-3 py-2 text-base text-black dark:border-neutral-700 dark:text-white"
          value={text}
          onChangeText={(value) => {
            setText(value);
            setOffline(false);
          }}
        />
        {processing ? (
          <View className="flex-row items-center gap-2">
            <ActivityIndicator />
            <Text className="text-base text-black dark:text-white">
              {t("import.ai.processing")}
            </Text>
          </View>
        ) : (
          <Button
            title={t("import.ai.start")}
            disabled={text.trim() === ""}
            onPress={() => {
              setJobId(null);
              startImport.reset();
              void start();
            }}
          />
        )}
        {offline ? (
          <Text className="text-base text-neutral-500">{t("import.problem.offline")}</Text>
        ) : failure && !processing ? (
          <Text className="text-base text-red-600">{failure}</Text>
        ) : null}
      </ScrollView>
    </>
  );
}
