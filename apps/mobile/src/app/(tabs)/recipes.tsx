import { activeFilterCount, NO_RECIPE_FILTERS, type RecipeFilters } from "@foodie/shared";
import { Image } from "expo-image";
import { Link, useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, FlatList, Pressable, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button } from "@/components/form-fields";
import { ActiveFilters, FilterButton, FilterSheet } from "@/components/recipe-filters";
import { SearchField } from "@/components/search-field";
import { minutesOf } from "@/lib/recipe-card";
import { useRecipeFacets, useRecipes } from "@/lib/recipes";
import { useDebounced } from "@/lib/use-debounced";

const SEARCH_DEBOUNCE_MS = 300;

/** The Household's Personal Recipes, searchable by title and Product. */
export default function RecipesScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const [search, setSearch] = useState("");
  const query = useDebounced(search, SEARCH_DEBOUNCE_MS);
  const [filters, setFilters] = useState<RecipeFilters>(NO_RECIPE_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const facets = useRecipeFacets();
  const recipes = useRecipes(query, filters);

  return (
    <SafeAreaView edges={["top"]} className="flex-1 bg-white dark:bg-black">
      <View className="flex-row items-center justify-between px-4 py-3">
        <Text className="text-3xl font-semibold text-black dark:text-white">
          {t("tabs.recipes")}
        </Text>
        <View className="flex-row items-center gap-2">
          <FilterButton filters={filters} onPress={() => setFiltersOpen(true)} />
          <Button title={t("recipes.new")} onPress={() => router.push("/recipes/new")} />
        </View>
      </View>
      <SearchField value={search} onChange={setSearch} />
      <ActiveFilters filters={filters} onChange={setFilters} />
      <FilterSheet
        visible={filtersOpen}
        filters={filters}
        facets={facets.data}
        onChange={setFilters}
        onClose={() => setFiltersOpen(false)}
      />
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
              {query.trim()
                ? t("search.noResults")
                : activeFilterCount(filters)
                  ? t("filters.noMatch")
                  : t("recipes.empty")}
            </Text>
          }
          renderItem={({ item }) => {
            const minutes = minutesOf(item);
            return (
              <Link href={{ pathname: "/recipes/[id]", params: { id: item.id } }} asChild>
                <Pressable className="flex-row items-center gap-3 rounded-2xl border border-neutral-200 p-3 dark:border-neutral-800">
                  {item.photo ? (
                    <Image
                      source={{ uri: item.photo.small }}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                      recyclingKey={item.id}
                      style={{ width: 64, height: 64, borderRadius: 12 }}
                    />
                  ) : null}
                  <View className="flex-1 gap-1">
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
                  </View>
                </Pressable>
              </Link>
            );
          }}
        />
      )}
    </SafeAreaView>
  );
}
