import { Link, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, FlatList, Pressable, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button } from "@/components/form-fields";
import { useImportDrafts } from "@/lib/imports";
import { useRecipes } from "@/lib/recipes";

/** The Household's Personal Recipes, with Import Drafts awaiting review on top. */
export default function RecipesScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const recipes = useRecipes();

  return (
    <SafeAreaView edges={["top"]} className="flex-1 bg-white dark:bg-black">
      <View className="flex-row items-center justify-between px-4 py-3">
        <Text className="text-3xl font-semibold text-black dark:text-white">
          {t("tabs.recipes")}
        </Text>
        <View className="flex-row gap-2">
          <Button
            variant="secondary"
            title={t("import.open")}
            onPress={() => router.push("/imports/new")}
          />
          <Button title={t("recipes.new")} onPress={() => router.push("/recipes/new")} />
        </View>
      </View>
      {recipes.isPending ? (
        <ActivityIndicator className="mt-8" />
      ) : recipes.isError ? (
        <View className="items-center gap-3 p-6">
          <Text className="text-base text-black dark:text-white">{t("recipes.loadFailed")}</Text>
          <Button
            variant="secondary"
            title={t("recipes.retry")}
            onPress={() => recipes.refetch()}
          />
        </View>
      ) : (
        <FlatList
          data={recipes.data}
          keyExtractor={(r) => r.id}
          refreshing={recipes.isRefetching}
          onRefresh={() => recipes.refetch()}
          contentContainerClassName="gap-2 px-4 pb-8"
          ListHeaderComponent={<ImportDrafts />}
          ListEmptyComponent={
            <Text className="mt-8 text-center text-base text-neutral-500">
              {t("recipes.empty")}
            </Text>
          }
          renderItem={({ item }) => {
            const minutes = item.totalMinutes ?? sumOrNull(item.prepMinutes, item.cookMinutes);
            return (
              <Link href={{ pathname: "/recipes/[id]", params: { id: item.id } }} asChild>
                <Pressable className="gap-1 rounded-2xl border border-neutral-200 p-4 dark:border-neutral-800">
                  <Text className="text-lg font-medium text-black dark:text-white">
                    {item.title}
                  </Text>
                  <Text className="text-sm text-neutral-500">
                    {[
                      t("recipes.servings", { count: item.servings }),
                      minutes !== null ? t("recipes.minutes", { count: minutes }) : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </Text>
                </Pressable>
              </Link>
            );
          }}
        />
      )}
    </SafeAreaView>
  );
}

/** Import Drafts stay listed here until confirmed or discarded. */
function ImportDrafts() {
  const { t } = useTranslation();
  const drafts = useImportDrafts();
  if (!drafts.data?.length) return null;
  return (
    <View className="mb-2 gap-2">
      <Text className="text-base font-medium text-neutral-500">{t("importDraft.list")}</Text>
      {drafts.data.map((draft) => (
        <Link
          key={draft.id}
          href={{ pathname: "/imports/drafts/[id]", params: { id: draft.id } }}
          asChild
        >
          <Pressable className="gap-1 rounded-2xl border border-dashed border-amber-500 p-4">
            <Text className="text-lg font-medium text-black dark:text-white">
              {draft.title || t("importDraft.untitled")}
            </Text>
            <Text className="text-sm text-neutral-500" numberOfLines={1}>
              {t("importDraft.review")} · {hostOf(draft.sourceUrl)}
            </Text>
          </Pressable>
        </Link>
      ))}
    </View>
  );
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function sumOrNull(a: number | null, b: number | null): number | null {
  return a === null && b === null ? null : (a ?? 0) + (b ?? 0);
}
