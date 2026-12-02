import Ionicons from "@expo/vector-icons/Ionicons";
import {
  ALLERGIES,
  type Allergy,
  activeFilterCount,
  NO_RECIPE_FILTERS,
  type RecipeFilters,
} from "@foodie/shared";
import { useTranslation } from "react-i18next";
import { Modal, Pressable, ScrollView, Switch, Text, View } from "react-native";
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
/** Marks the Health Profile's filters; readable on both light and dark backgrounds. */
const HEALTH_GREEN = "#059669";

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

/**
 * The Health Profile's diet and allergies, applied on their own (ADR 0048): `filters` is what
 * the profile asks for, `on` whether it applies now. The user can switch it off for a while.
 */
export type HealthFilters = {
  filters: RecipeFilters;
  on: boolean;
  onToggle: (on: boolean) => void;
};

/**
 * The active filters as chips under the header: tap one to remove it, or clear them all. The
 * Health Profile's filters come first as one marked chip that switches them off and on; "Clear
 * all" leaves them alone.
 */
export function ActiveFilters({
  filters,
  onChange,
  health,
}: {
  filters: RecipeFilters;
  onChange: (filters: RecipeFilters) => void;
  health?: HealthFilters;
}) {
  const { t } = useTranslation();
  const label = useChipLabel();
  const chips = filterChips(filters);
  const healthChips = health ? filterChips(health.filters) : [];
  if (!chips.length && !healthChips.length) return null;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      className="grow-0"
      contentContainerClassName="gap-2 px-4 pb-3"
    >
      {health && healthChips.length ? (
        <Pressable
          accessibilityRole="button"
          testID="health-filter"
          accessibilityHint={t(health.on ? "filters.healthTurnOff" : "filters.healthTurnOn")}
          onPress={() => health.onToggle(!health.on)}
          className={`flex-row items-center gap-1 rounded-full px-3 py-1.5 ${
            health.on
              ? "bg-emerald-100 dark:bg-emerald-950"
              : "border border-dashed border-neutral-300 dark:border-neutral-700"
          }`}
        >
          <Ionicons
            name={health.on ? "medkit" : "medkit-outline"}
            size={14}
            color={health.on ? HEALTH_GREEN : ICON_GREY}
          />
          <Text
            className={health.on ? "text-emerald-900 dark:text-emerald-100" : "text-neutral-500"}
          >
            {health.on
              ? t("filters.healthChip", { list: healthChips.map(label).join(", ") })
              : t("filters.healthOff")}
          </Text>
          {health.on ? <Ionicons name="close" size={14} color={HEALTH_GREEN} /> : null}
        </Pressable>
      ) : null}
      {chips.length ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => onChange(NO_RECIPE_FILTERS)}
          className="rounded-full border border-neutral-300 px-3 py-1.5 dark:border-neutral-700"
        >
          <Text className="font-medium text-black dark:text-white">{t("filters.clearAll")}</Text>
        </Pressable>
      ) : null}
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
 * Profile's values; with `health`, the sheet also switches the Health Profile's filters.
 */
export function FilterSheet({
  visible,
  filters,
  facets,
  onChange,
  onClose,
  health,
}: {
  visible: boolean;
  filters: RecipeFilters;
  facets: Facets | undefined;
  onChange: (filters: RecipeFilters) => void;
  onClose: () => void;
  health?: HealthFilters;
}) {
  const { t } = useTranslation();
  const label = useChipLabel();
  const healthChips = health ? filterChips(health.filters) : [];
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
          {health && healthChips.length ? (
            <View className="flex-row items-center gap-3">
              <View className="flex-1 gap-1">
                <Text className="text-base font-semibold text-black dark:text-white">
                  {t("filters.healthTitle")}
                </Text>
                <Text className="text-sm text-neutral-500">
                  {healthChips.map(label).join(", ")}
                </Text>
                <Text className="text-sm text-neutral-500">{t("filters.healthNote")}</Text>
              </View>
              <Switch
                accessibilityLabel={t("filters.healthTitle")}
                value={health.on}
                onValueChange={health.onToggle}
              />
            </View>
          ) : null}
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
