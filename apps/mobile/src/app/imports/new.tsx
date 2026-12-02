import { onlineManager } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import { Button, TextField } from "@/components/form-fields";
import { linkFromText } from "@/lib/import-draft";
import { useSiteImport } from "@/lib/imports";

type Problem = "offline" | "invalid-link" | "unavailable" | "no-recipe" | "failed";

/**
 * Import from a link: Site Import reads the page's schema.org/Recipe into an Import Draft for
 * review. A page without one gets the AI Import offer instead. Needs a connection.
 */
export default function ImportScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const siteImport = useSiteImport();
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<{ kind: Problem; url?: string } | null>(null);

  function start() {
    const url = linkFromText(text);
    if (!url) return setProblem({ kind: "invalid-link" });
    if (!onlineManager.isOnline()) return setProblem({ kind: "offline" });
    setProblem(null);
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
        <Text className="text-base text-neutral-600 dark:text-neutral-400">
          {t("import.intro")}
        </Text>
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
        ) : (
          <>
            <Button title={t("import.start")} disabled={text.trim() === ""} onPress={start} />
            <Button
              variant="secondary"
              title={t("import.pasteText")}
              onPress={() => router.push("/imports/ai")}
            />
          </>
        )}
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
