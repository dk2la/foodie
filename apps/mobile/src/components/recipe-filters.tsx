import Ionicons from "@expo/vector-icons/Ionicons";
import {
  ALLERGIES,
  type Allergy,
  activeFilterCount,
  NO_RECIPE_FILTERS,
  type RecipeFilters,
} from "@foodie/shared";
import { useTranslation } from "react-i18next";
import { Modal, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { MultiChoice, SingleChoice } from "@/components/chips";
import {
  FILTER_DIETS,
  type FilterChip,
  filterChips,
  MAX_MINUTES_OPTIONS,
  withoutChip,
} from "@/lib/recipe-filters";

type Facets = { tags: string[]; cuisines: string[] };

/** Readable on both light and dark backgrounds. */
const ICON_GREY = "#737373";

/** The tab header button that opens the filter sheet, with the number of active filters. */
export function FilterButton({
  filters,
  onPress,
}: {
  filters: RecipeFilters;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const count = activeFilterCount(filters);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("filters.open")}
      onPress={onPress}
      className="flex-row items-center gap-1.5 rounded-full border border-neutral-300 px-3 py-2 dark:border-neutral-700"
    >
      <Ionicons name="options-outline" size={18} color={ICON_GREY} />
      <Text className="text-black dark:text-white">{t("filters.open")}</Text>
      {count ? (
        <View className="min-w-5 items-center rounded-full bg-black px-1.5 dark:bg-white">
          <Text className="text-xs font-semibold text-white dark:text-black">{count}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

/** The active filters as chips under the header: tap one to remove it, or clear them all. */
export function ActiveFilters({
  filters,
  onChange,
}: {
  filters: RecipeFilters;
  onChange: (filters: RecipeFilters) => void;
}) {
  const { t } = useTranslation();
  const label = useChipLabel();
  const chips = filterChips(filters);
  if (!chips.length) return null;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      className="grow-0"
      contentContainerClassName="gap-2 px-4 pb-3"
    >
      <Pressable
        accessibilityRole="button"
        onPress={() => onChange(NO_RECIPE_FILTERS)}
        className="rounded-full border border-neutral-300 px-3 py-1.5 dark:border-neutral-700"
      >
        <Text className="font-medium text-black dark:text-white">{t("filters.clearAll")}</Text>
      </Pressable>
      {chips.map((chip) => (
        <Pressable
          key={`${chip.kind}:${chip.value}`}
          accessibilityRole="button"
          accessibilityHint={t("filters.remove")}
          onPress={() => onChange(withoutChip(filters, chip))}
          className="flex-row items-center gap-1 rounded-full bg-neutral-100 px-3 py-1.5 dark:bg-neutral-900"
        >
          <Text className="text-black dark:text-white">{label(chip)}</Text>
          <Ionicons name="close" size={14} color={ICON_GREY} />
        </Pressable>
      ))}
    </ScrollView>
  );
}

function useChipLabel() {
  const { t } = useTranslation();
  return (chip: FilterChip): string => {
    switch (chip.kind) {
      case "maxMinutes":
        return t("filters.upTo", { count: chip.value });
      case "diet":
        return t(`health.diet.${chip.value}`);
      case "allergen":
        return t("filters.withoutItem", { name: t(`health.allergy.${chip.value}`) });
      case "cuisine":
      case "tag":
        return chip.value;
    }
  };
}

/**
 * The filter sheet: changes apply to the list at once. Diet and allergens use the Health
 * Profile's values, so the Health Profile can pre-fill them.
 */
export function FilterSheet({
  visible,
  filters,
  facets,
  onChange,
  onClose,
}: {
  visible: boolean;
  filters: RecipeFilters;
  facets: Facets | undefined;
  onChange: (filters: RecipeFilters) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const set = (patch: Partial<RecipeFilters>) => onChange({ ...filters, ...patch });
  const options = (values: readonly string[]) => values.map((v) => ({ value: v, label: v }));

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView edges={["bottom"]} className="flex-1 bg-white dark:bg-black">
        <View className="flex-row items-center justify-between px-4 py-4">
          <Pressable
            accessibilityRole="button"
            disabled={!activeFilterCount(filters)}
            onPress={() => onChange(NO_RECIPE_FILTERS)}
          >
            <Text
              className={`text-base ${
                activeFilterCount(filters) ? "text-black dark:text-white" : "text-neutral-400"
              }`}
            >
              {t("filters.clearAll")}
            </Text>
          </Pressable>
          <Text className="text-lg font-semibold text-black dark:text-white">
            {t("filters.title")}
          </Text>
          <Pressable accessibilityRole="button" onPress={onClose}>
            <Text className="text-base font-semibold text-black dark:text-white">
              {t("filters.done")}
            </Text>
          </Pressable>
        </View>
        <ScrollView contentContainerClassName="gap-6 px-4 pb-8">
          <Section title={t("filters.time")}>
            <SingleChoice
              options={MAX_MINUTES_OPTIONS.map((m) => ({
                value: String(m),
                label: t("filters.upTo", { count: m }),
              }))}
              value={filters.maxMinutes !== null ? String(filters.maxMinutes) : null}
              onChange={(v) => set({ maxMinutes: v === null ? null : Number(v) })}
            />
          </Section>
          <Section title={t("filters.diet")}>
            <SingleChoice
              options={FILTER_DIETS.map((d) => ({ value: d, label: t(`health.diet.${d}`) }))}
              value={filters.diet === "omnivore" ? null : filters.diet}
              onChange={(diet) => set({ diet })}
            />
          </Section>
          <Section title={t("filters.without")}>
            <MultiChoice<Allergy>
              options={ALLERGIES.map((a) => ({ value: a, label: t(`health.allergy.${a}`) }))}
              values={filters.allergens}
              onChange={(allergens) => set({ allergens })}
            />
          </Section>
          <Text className="text-sm text-neutral-500">{t("filters.dietNote")}</Text>
          {facets?.cuisines.length ? (
            <Section title={t("filters.cuisine")}>
              <MultiChoice
                options={options(facets.cuisines)}
                values={filters.cuisines}
                onChange={(cuisines) => set({ cuisines })}
              />
            </Section>
          ) : null}
          {facets?.tags.length ? (
            <Section title={t("filters.tags")}>
              <MultiChoice
                options={options(facets.tags)}
                values={filters.tags}
                onChange={(tags) => set({ tags })}
              />
            </Section>
          ) : null}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View className="gap-3">
      <Text className="text-base font-semibold text-black dark:text-white">{title}</Text>
      {children}
    </View>
  );
}
