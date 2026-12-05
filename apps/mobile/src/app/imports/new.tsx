import { videoPlatformOf } from "@foodie/shared";
import { onlineManager } from "@tanstack/react-query";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import { Button, TextField } from "@/components/form-fields";
import { aiErrorMessageKey } from "@/lib/ai-errors";
import { importJobFailureKey, linkFromText, pasteTextFallback } from "@/lib/import-draft";
import { useImportJob, useSiteImport, useStartVideoImport } from "@/lib/imports";
import { requireAiImport } from "@/lib/pro";
import { askForImportNotifications } from "@/lib/push-notifier";

type Problem = "offline" | "invalid-link" | "unavailable" | "no-recipe" | "failed";

/**
 * Import from a link: Site Import reads the page's schema.org/Recipe into an Import Draft for
 * review. A page without one gets the AI Import offer instead. A YouTube, TikTok or Instagram
 * link starts a video AI Import (Pro or a Trial Import) that runs in the background: the user may leave, and the
 * import shows in Recipes until its draft is ready. When the video can't be read, the user is
 * offered to paste its description instead (ADR 0010). Needs a connection. Opened with a
 * `shared` link from another app (the share sheet, ADR 0054), it says so and starts the import at once.
 */
export default function ImportScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const siteImport = useSiteImport();
  const videoImport = useStartVideoImport();
  const { shared } = useLocalSearchParams<{ shared?: string }>();
  const [text, setText] = useState(shared ?? "");
  const [problem, setProblem] = useState<{ kind: Problem; url?: string } | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const job = useImportJob(jobId);

  const draftId = job.data?.status === "ready" ? job.data.draftId : null;
  useEffect(() => {
    if (draftId) router.replace({ pathname: "/imports/drafts/[id]", params: { id: draftId } });
  }, [draftId, router]);

  const videoProcessing =
    videoImport.isPending ||
    (jobId !== null && (job.data === undefined || job.data.status === "processing"));
  const videoFailure =
    job.data?.status === "failed"
      ? t(importJobFailureKey(job.data.error, "video"))
      : videoImport.isError
        ? t(aiErrorMessageKey(videoImport.error, "import.ai.failed"))
        : job.isError
          ? t("import.ai.failed")
          : null;

  const fallback = job.data ? pasteTextFallback(job.data) : null;

  // A shared link starts once, when the screen opens.
  const startedShared = useRef(false);
  useEffect(() => {
    if (!shared || startedShared.current) return;
    startedShared.current = true;
    void start(shared);
  });

  async function start(input: string = text) {
    const url = linkFromText(input);
    if (!url) return setProblem({ kind: "invalid-link" });
    if (!onlineManager.isOnline()) return setProblem({ kind: "offline" });
    setProblem(null);
    setJobId(null);
    videoImport.reset();
    if (videoPlatformOf(url)) {
      // Pro or a Trial Import left; otherwise the paywall.
      if (!(await requireAiImport())) return;
      videoImport.mutate(url, {
        onSuccess: (started) => {
          setJobId(started.id);
          // The video takes a while: offer a push for when it is done (ADR 0057).
          void askForImportNotifications();
        },
      });
      return;
    }
    siteImport.mutate(url, {
      onSuccess: (outcome) => {
        if (outcome.kind === "draft") {
          router.replace({ pathname: "/imports/drafts/[id]", params: { id: outcome.draft.id } });
        } else {
          setProblem({ kind: outcome.kind, url });
        }
      },
      onError: () => setProblem({ kind: "failed" }),
    });
  }

  return (
    <>
      <Stack.Screen options={{ headerShown: true, title: t("import.title") }} />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        className="flex-1 bg-white dark:bg-black"
        contentContainerClassName="gap-4 p-4"
      >
        {shared ? (
          <Text className="text-base font-medium text-black dark:text-white">
            {t("import.shared")}
          </Text>
        ) : (
          <Text className="text-base text-neutral-600 dark:text-neutral-400">
            {t("import.intro")}
          </Text>
        )}
        <TextField
          label={t("import.link")}
          placeholder="https://"
          autoCapitalize="none"
          keyboardType="url"
          invalid={problem?.kind === "invalid-link"}
          value={text}
          onChange={(v) => {
            setText(v ?? "");
            setProblem(null);
          }}
        />
        {siteImport.isPending ? (
          <View className="flex-row items-center gap-2">
            <ActivityIndicator />
            <Text className="text-base text-black dark:text-white">{t("import.reading")}</Text>
          </View>
        ) : videoProcessing ? (
          <View className="gap-2">
            <View className="flex-row items-center gap-2">
              <ActivityIndicator />
              <Text className="flex-1 text-base text-black dark:text-white">
                {t("import.video.processing")}
              </Text>
            </View>
            <Text className="text-base text-neutral-500">{t("import.video.background")}</Text>
          </View>
        ) : (
          <>
            <Button
              title={t("import.start")}
              disabled={text.trim() === ""}
              onPress={() => void start()}
            />
            <Button
              variant="secondary"
              title={t("import.pasteText")}
              onPress={() => router.push("/imports/ai")}
            />
          </>
        )}
        {videoFailure && !videoProcessing ? (
          <Text className="text-base text-red-600">{videoFailure}</Text>
        ) : null}
        {fallback && !videoProcessing ? (
          <Button
            title={t("import.video.pasteDescription")}
            onPress={() => router.push({ pathname: "/imports/ai", params: fallback })}
          />
        ) : null}
        {problem?.kind === "no-recipe" ? (
          <AiImportOffer url={problem.url ?? ""} />
        ) : problem ? (
          <Text
            className={`text-base ${problem.kind === "offline" ? "text-neutral-500" : "text-red-600"}`}
          >
            {t(`import.problem.${problem.kind}`)}
          </Text>
        ) : null}
      </ScrollView>
    </>
  );
}

/** The page has no recipe markup: AI Import (Pro or a Trial Import) can read it instead. */
function AiImportOffer({ url }: { url: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  return (
    <View className="gap-3 rounded-2xl border border-neutral-200 p-4 dark:border-neutral-800">
      <Text className="text-lg font-medium text-black dark:text-white">
        {t("import.problem.no-recipe")}
      </Text>
      <Text className="text-base text-neutral-600 dark:text-neutral-400">
        {t("import.noRecipe.offer")}
      </Text>
      <Button
        title={t("import.noRecipe.tryAi")}
        onPress={() => router.push({ pathname: "/imports/ai", params: { url } })}
      />
    </View>
  );
}
