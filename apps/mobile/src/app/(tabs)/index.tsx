import {
  activeFilterCount,
  healthProfileFilters,
  type RecipeFilters,
  type RecipeSummary,
  withHealthProfile,
} from "@foodie/shared";
import { FlashList } from "@shopify/flash-list";
import { Image } from "expo-image";
import { Link } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { FavoriteButton } from "@/components/favorite-button";
import { Button } from "@/components/form-fields";
import {
  ActiveFilters,
  FilterButton,
  FilterSheet,
  type HealthFilters,
} from "@/components/recipe-filters";
import { SearchField } from "@/components/search-field";
import { useCatalog, useCatalogFacets } from "@/lib/catalog";
import { deviceAnswers } from "@/lib/onboarding";
import { catalogFiltersFromAnswers } from "@/lib/onboarding-answers";
import { minutesOf } from "@/lib/recipe-card";
import { useDebounced } from "@/lib/use-debounced";
import { useHealthProfile } from "@/lib/use-health-profile";

const SEARCH_DEBOUNCE_MS = 300;

/** Shown while a photo loads, or for a Catalog Recipe without one: a soft neutral blur. */
const PHOTO_PLACEHOLDER = { blurhash: "L5H2EC=PM+yV0g-mq.wG9c010J}I" };

/** The Catalog tab: Catalog Recipes in the UI language, loaded a page at a time, searchable. */
export default function CatalogScreen() {
  const { t } = useTranslation();
  const [search, setSearch] = useState("");
  const query = useDebounced(search, SEARCH_DEBOUNCE_MS);
  // Diet and allergy answers kept on the device without health consent start as manual
  // filters the User can change (ADR 0070).
  const [filters, setFilters] = useState<RecipeFilters>(() =>
    catalogFiltersFromAnswers(deviceAnswers()),
  );
  const [filtersOpen, setFiltersOpen] = useState(false);
  // The Health Profile's diet and allergies apply by default (ADR 0048). It comes from the
  // persisted query cache, so it applies offline too, and a saved change applies at once.
  // Switching it off lasts as long as this screen: until the app restarts.
  const profile = useHealthProfile().data;
  const [healthOn, setHealthOn] = useState(true);
  const health: HealthFilters = {
    filters: healthProfileFilters(profile),
    on: healthOn,
    onToggle: setHealthOn,
  };
  const applied = healthOn ? withHealthProfile(filters, profile) : filters;
  const facets = useCatalogFacets();
  const catalog = useCatalog(query, applied);
  const recipes = catalog.data?.pages.flatMap((p) => p.recipes) ?? [];

  return (
    <SafeAreaView edges={["top"]} className="flex-1 bg-white dark:bg-black">
      <View className="flex-row items-center justify-between px-4 py-3">
        <Text className="text-3xl font-semibold text-black dark:text-white">
          {t("tabs.catalog")}
        </Text>
        <FilterButton filters={applied} onPress={() => setFiltersOpen(true)} />
      </View>
      <SearchField value={search} onChange={setSearch} />
      <ActiveFilters filters={filters} onChange={setFilters} health={health} />
      <FilterSheet
        visible={filtersOpen}
        filters={filters}
        facets={facets.data}
        onChange={setFilters}
        onClose={() => setFiltersOpen(false)}
        health={health}
      />
      {catalog.isPending ? (
        <ActivityIndicator className="mt-8" />
      ) : catalog.isError ? (
        <View className="items-center gap-3 p-6">
          <Text className="text-base text-black dark:text-white">{t("catalog.loadFailed")}</Text>
          <Button
            variant="secondary"
            title={t("recipes.retry")}
            onPress={() => catalog.refetch()}
          />
        </View>
      ) : (
        <FlashList
          data={recipes}
          keyExtractor={(r) => r.id}
          numColumns={2}
          refreshing={catalog.isRefetching && !catalog.isFetchingNextPage}
          onRefresh={() => catalog.refetch()}
          onEndReached={() => {
            if (catalog.hasNextPage && !catalog.isFetchingNextPage) void catalog.fetchNextPage();
          }}
          onEndReachedThreshold={0.5}
          contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 32 }}
          ListEmptyComponent={
            <Text className="mt-8 text-center text-base text-neutral-500">
              {query.trim()
                ? t("search.noResults")
                : activeFilterCount(applied)
                  ? t("filters.noMatch")
                  : t("catalog.empty")}
            </Text>
          }
          ListFooterComponent={
            catalog.isFetchingNextPage ? <ActivityIndicator className="my-4" /> : null
          }
          renderItem={({ item }) => <CatalogTile recipe={item} />}
        />
      )}
    </SafeAreaView>
  );
}

function CatalogTile({ recipe }: { recipe: RecipeSummary }) {
  const { t } = useTranslation();
  const minutes = minutesOf(recipe);
  return (
    <Link href={{ pathname: "/catalog/[id]", params: { id: recipe.id } }} asChild>
      <Pressable className="m-1 flex-1 gap-2 pb-3">
        <View>
          <Image
            source={recipe.photo ? { uri: recipe.photo.small } : null}
            placeholder={PHOTO_PLACEHOLDER}
            contentFit="cover"
            cachePolicy="memory-disk"
            recyclingKey={recipe.id}
            transition={150}
            style={{ aspectRatio: 4 / 3, borderRadius: 16 }}
          />
          <FavoriteButton
            recipe={recipe}
            size={20}
            className="absolute right-2 top-2 rounded-full bg-white/80 p-1.5 dark:bg-black/60"
          />
        </View>
        <Text numberOfLines={2} className="text-base font-medium text-black dark:text-white">
          {recipe.title}
        </Text>
        {minutes !== null ? (
          <Text className="text-sm text-neutral-500">
            {t("recipes.minutes", { count: minutes })}
          </Text>
        ) : null}
      </Pressable>
    </Link>
  );
}
