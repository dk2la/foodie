import { Link, useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, FlatList, Pressable, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button } from "@/components/form-fields";
import { useRecipes } from "@/lib/recipes";

/** The Household's Personal Recipes. */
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
        <Button title={t("recipes.new")} onPress={() => router.push("/recipes/new")} />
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

function sumOrNull(a: number | null, b: number | null): number | null {
  return a === null && b === null ? null : (a ?? 0) + (b ?? 0);
}
