import {
  activeFilterCount,
  NO_RECIPE_FILTERS,
  type RecipeFilters,
  type RecipeSummary,
} from "@foodie/shared";
import { Image } from "expo-image";
import { Link, useRouter } from "expo-router";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, Pressable, SectionList, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { FavoriteButton } from "@/components/favorite-button";
import { Button } from "@/components/form-fields";
import { ActiveFilters, FilterButton, FilterSheet } from "@/components/recipe-filters";
import { SearchField } from "@/components/search-field";
import { useFavorites } from "@/lib/favorites";
import { importJobFailureKey, pasteTextFallback } from "@/lib/import-draft";
import { useDismissImportJob, useImportDrafts, useImportJobs } from "@/lib/imports";
import { minutesOf } from "@/lib/recipe-card";
import { useRecipeFacets, useRecipes } from "@/lib/recipes";
import { useDebounced } from "@/lib/use-debounced";

const SEARCH_DEBOUNCE_MS = 300;

type Section = { key: "favorites" | "personal"; data: RecipeSummary[] };

/**
 * The Household's Favorites and Personal Recipes, with AI Imports still running or failed and
 * Import Drafts awaiting review on top; search finds Personal Recipes by title and Product.
 */
export default function RecipesScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const [search, setSearch] = useState("");
  const query = useDebounced(search, SEARCH_DEBOUNCE_MS);
  const searching = query.trim() !== "";
  const [filters, setFilters] = useState<RecipeFilters>(NO_RECIPE_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filtered = activeFilterCount(filters) > 0;
  const facets = useRecipeFacets();
  const recipes = useRecipes(query, filters);
  const favorites = useFavorites();

  // Favorites show when there are some and no search or filter; Personal Recipes always, with a
  // hint when empty.
  const sections: Section[] = [
    ...(!searching && !filtered && favorites.data?.length
      ? [{ key: "favorites" as const, data: favorites.data }]
      : []),
    { key: "personal", data: recipes.data ?? [] },
  ];

  return (
    <SafeAreaView edges={["top"]} className="flex-1 bg-white dark:bg-black">
      <View className="flex-row items-center justify-between px-4 py-3">
        <Text className="text-3xl font-semibold text-black dark:text-white">
          {t("tabs.recipes")}
        </Text>
        <View className="flex-row items-center gap-2">
          <FilterButton filters={filters} onPress={() => setFiltersOpen(true)} />
          <Button
            variant="secondary"
            title={t("import.open")}
            onPress={() => router.push("/imports/new")}
          />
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
        <SectionList
          sections={sections}
          keyExtractor={(r) => r.id}
          refreshing={recipes.isRefetching || favorites.isRefetching}
          onRefresh={() => {
            void recipes.refetch();
            void favorites.refetch();
          }}
          stickySectionHeadersEnabled={false}
          ListHeaderComponent={
            searching ? undefined : (
              <>
                <ImportJobs />
                <ImportDrafts />
              </>
            )
          }
          contentContainerClassName="gap-2 px-4 pb-8"
          renderSectionHeader={({ section }) => (
            <Text className="pt-2 text-xl font-semibold text-black dark:text-white">
              {t(section.key === "favorites" ? "favorites.title" : "recipes.personal")}
            </Text>
          )}
          renderSectionFooter={({ section }) =>
            section.key === "personal" && !section.data.length ? (
              <Text className="mt-4 text-center text-base text-neutral-500">
                {searching
                  ? t("search.noResults")
                  : filtered
                    ? t("filters.noMatch")
                    : t("recipes.empty")}
              </Text>
            ) : null
          }
          renderItem={({ item, section }) =>
            section.key === "favorites" ? (
              <RecipeRow recipe={item} pathname="/catalog/[id]">
                <FavoriteButton recipe={item} />
              </RecipeRow>
            ) : (
              <RecipeRow recipe={item} pathname="/recipes/[id]" />
            )
          }
        />
      )}
    </SafeAreaView>
  );
}

function RecipeRow({
  recipe,
  pathname,
  children,
}: {
  recipe: RecipeSummary;
  pathname: "/recipes/[id]" | "/catalog/[id]";
  /** Trailing action. */
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const minutes = minutesOf(recipe);
  return (
    <Link href={{ pathname, params: { id: recipe.id } }} asChild>
      <Pressable className="flex-row items-center gap-3 rounded-2xl border border-neutral-200 p-3 dark:border-neutral-800">
        {recipe.photo ? (
          <Image
            source={{ uri: recipe.photo.small }}
            contentFit="cover"
            cachePolicy="memory-disk"
            recyclingKey={recipe.id}
            style={{ width: 64, height: 64, borderRadius: 12 }}
          />
        ) : null}
        <View className="flex-1 gap-1">
          <Text className="text-lg font-medium text-black dark:text-white">{recipe.title}</Text>
          <Text className="text-sm text-neutral-500">
            {[
              t("recipes.servings", { count: recipe.servings }),
              minutes !== null ? t("recipes.minutes", { count: minutes }) : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </Text>
        </View>
        {children}
      </Pressable>
    </Link>
  );
}

/**
 * AI Imports running in the background, and failed ones until dismissed; a failed video import
 * offers pasting its description instead. A ready one is listed as its Import Draft below.
 */
function ImportJobs() {
  const { t } = useTranslation();
  const router = useRouter();
  const jobs = useImportJobs();
  const dismiss = useDismissImportJob();
  const shown = jobs.data?.filter((job) => job.status !== "ready") ?? [];
  if (shown.length === 0) return null;
  return (
    <View className="mb-2 gap-2">
      {shown.map((job) => {
        const fallback = pasteTextFallback(job);
        return (
          <View
            key={job.id}
            className="gap-3 rounded-2xl border border-neutral-200 p-4 dark:border-neutral-800"
          >
            <View className="flex-row items-center gap-3">
              {job.status === "processing" ? <ActivityIndicator /> : null}
              <View className="flex-1 gap-1">
                <Text
                  className={`text-base font-medium ${job.status === "failed" ? "text-red-600" : "text-black dark:text-white"}`}
                >
                  {t(job.status === "failed" ? "import.jobs.failed" : "import.jobs.processing")}
                </Text>
                <Text className="text-sm text-neutral-500" numberOfLines={2}>
                  {job.sourceUrl ? hostOf(job.sourceUrl) : t("importDraft.fromText")}
                  {job.status === "failed"
                    ? ` · ${t(importJobFailureKey(job.error, job.kind))}`
                    : ""}
                </Text>
              </View>
              {job.status === "failed" ? (
                <Pressable
                  accessibilityRole="button"
                  hitSlop={8}
                  disabled={dismiss.isPending}
                  onPress={() => dismiss.mutate(job.id)}
                >
                  <Text className="text-base text-neutral-500">{t("import.jobs.dismiss")}</Text>
                </Pressable>
              ) : null}
            </View>
            {fallback ? (
              <Button
                variant="secondary"
                title={t("import.video.pasteDescription")}
                onPress={() => router.push({ pathname: "/imports/ai", params: fallback })}
              />
            ) : null}
          </View>
        );
      })}
    </View>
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
              {t("importDraft.review")} ·{" "}
              {draft.sourceUrl ? hostOf(draft.sourceUrl) : t("importDraft.fromText")}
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
