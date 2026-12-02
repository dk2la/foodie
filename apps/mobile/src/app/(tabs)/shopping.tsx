import Ionicons from "@expo/vector-icons/Ionicons";
import {
  type DateRange,
  groupShoppingList,
  type Quantity,
  type ShoppingList,
  type ShoppingListItem,
  storeSectionName,
  toIsoDate,
} from "@foodie/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, Alert, Pressable, ScrollView, Share, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Chips, Label, TextField } from "@/components/form-fields";
import { ShoppingItemRow } from "@/components/shopping-item-row";
import { formatDate, WeekStrip } from "@/components/week-strip";
import { DEFAULT_LANGUAGE, isLanguage } from "@/i18n/languages";
import { formatAmount } from "@/lib/recipe-card";
import {
  customRange,
  quantityText,
  type RANGE_DAYS,
  rangeOfDays,
  shoppingListText,
  toBuyFirst,
} from "@/lib/shopping-items";
import {
  useBuildShoppingList,
  useManualItems,
  useSetPantryStaple,
  useShoppingList,
} from "@/lib/shopping-list";

type Choice = `${(typeof RANGE_DAYS)[number]}` | "custom";

const CHOICE_LABEL = {
  "1": "shopping.oneDay",
  "2": "shopping.twoDays",
  "3": "shopping.threeDays",
  "7": "shopping.week",
  custom: "shopping.custom",
} as const;

/** The Shopping List: pick a date range of the Meal Plan, build the list, view it (also offline). */
export default function ShoppingScreen() {
  const { t } = useTranslation();
  const list = useShoppingList();
  const build = useBuildShoppingList();
  const today = toIsoDate();
  const [choice, setChoice] = useState<Choice>("3");
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const range: DateRange =
    choice === "custom" ? customRange(from, to) : rangeOfDays(today, Number(choice));

  return (
    <SafeAreaView edges={["top"]} className="flex-1 bg-white dark:bg-black">
      <ScrollView contentContainerClassName="gap-6 px-4 pb-10 pt-3">
        <Text className="text-3xl font-semibold text-black dark:text-white">
          {t("tabs.shopping")}
        </Text>

        <View className="gap-3">
          <Chips
            options={(Object.keys(CHOICE_LABEL) as Choice[]).map((value) => ({
              value,
              label: t(CHOICE_LABEL[value]),
            }))}
            selected={choice}
            onSelect={setChoice}
          />
          {choice === "custom" ? (
            <>
              <Label>{t("shopping.from")}</Label>
              <WeekStrip selected={from} onSelect={setFrom} />
              <Label>{t("shopping.to")}</Label>
              <WeekStrip selected={range.to} onSelect={setTo} />
            </>
          ) : null}
          <Button
            title={build.isPending ? t("shopping.building") : t("shopping.build")}
            disabled={build.isPending}
            onPress={() => build.mutate(range)}
          />
          {build.isError ? (
            <Text className="text-sm text-red-600">{t("shopping.buildFailed")}</Text>
          ) : null}
        </View>

        {list.isPending ? (
          <ActivityIndicator />
        ) : list.isError ? (
          <View className="items-center gap-3">
            <Text className="text-base text-black dark:text-white">{t("shopping.loadFailed")}</Text>
            <Button variant="secondary" title={t("recipes.retry")} onPress={() => list.refetch()} />
          </View>
        ) : list.data ? (
          <Items list={list.data} />
        ) : (
          <Text className="text-base text-neutral-500">{t("shopping.noList")}</Text>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Items({ list }: { list: ShoppingList }) {
  const { t, i18n } = useTranslation();
  const language = isLanguage(i18n.language) ? i18n.language : DEFAULT_LANGUAGE;
  const [staplesOpen, setStaplesOpen] = useState(false);
  const setPantryStaple = useSetPantryStaple();
  const manual = useManualItems();
  const day = (date: string) =>
    formatDate(date, i18n.language, { weekday: "short", day: "numeric", month: "short" });
  const dates = list.from === list.to ? day(list.from) : `${day(list.from)} – ${day(list.to)}`;
  const format = ({ amount, unit }: Quantity) =>
    `${formatAmount(amount, i18n.language)} ${t(`units.${unit}`)}`;
  const { sections, pantryStaples } = groupShoppingList(list.items);
  const [draft, setDraft] = useState("");
  /** The manual item being renamed; null while adding a new one. */
  const [editing, setEditing] = useState<string | null>(null);

  const save = () => {
    if (!draft.trim()) return;
    if (editing) manual.rename(editing, draft);
    else manual.add(draft);
    setDraft("");
    setEditing(null);
  };

  const share = () =>
    void Share.share({
      message: shoppingListText(list, {
        title: t("shopping.shareTitle", { dates }),
        sectionName: (section) => storeSectionName(section, language),
        pantryStaples: t("shopping.pantryStaplesShare"),
        format,
      }),
    });

  // A long press edits a manual item, or moves a Product between the list and the Pantry Staples.
  const onLongPress = (item: ShoppingListItem) => {
    const { productId } = item;
    if (item.kind === "manual") {
      Alert.alert(item.name, undefined, [
        { text: t("shopping.cancel"), style: "cancel" },
        {
          text: t("shopping.edit"),
          onPress: () => {
            setEditing(item.id);
            setDraft(item.name);
          },
        },
        { text: t("shopping.remove"), style: "destructive", onPress: () => manual.remove(item.id) },
      ]);
    } else if (productId) {
      Alert.alert(item.name, undefined, [
        { text: t("shopping.cancel"), style: "cancel" },
        item.pantryStaple
          ? { text: t("shopping.needToBuy"), onPress: () => setPantryStaple(productId, false) }
          : { text: t("shopping.haveAtHome"), onPress: () => setPantryStaple(productId, true) },
      ]);
    }
  };
  const rows = (items: ShoppingListItem[]) =>
    toBuyFirst(items).map((item) => (
      <ShoppingItemRow
        key={item.id}
        item={item}
        quantity={quantityText(item, format)}
        onLongPress={item.productId || item.kind === "manual" ? () => onLongPress(item) : undefined}
      />
    ));

  return (
    <View className="gap-3">
      <View className="flex-row items-center justify-between gap-3">
        <Text className="flex-1 text-lg font-medium text-black dark:text-white">{dates}</Text>
        {list.items.length > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("shopping.share")}
            onPress={share}
            hitSlop={8}
            className="flex-row items-center gap-1"
          >
            <Ionicons name="share-outline" size={20} color="#737373" />
            <Text className="text-base text-neutral-500">{t("shopping.share")}</Text>
          </Pressable>
        ) : null}
      </View>

      <View className="flex-row items-center gap-2">
        <View className="flex-1">
          <TextField
            value={draft}
            onChange={(value) => setDraft(value ?? "")}
            placeholder={t("shopping.addPlaceholder")}
            accessibilityLabel={editing ? t("shopping.edit") : t("shopping.addPlaceholder")}
            returnKeyType="done"
            onSubmitEditing={save}
            maxLength={200}
          />
        </View>
        <Button title={editing ? t("shopping.save") : t("shopping.add")} onPress={save} />
        {editing ? (
          <Button
            variant="secondary"
            title={t("shopping.cancel")}
            onPress={() => {
              setEditing(null);
              setDraft("");
            }}
          />
        ) : null}
      </View>

      {list.items.length === 0 ? (
        <Text className="text-base text-neutral-500">{t("shopping.empty")}</Text>
      ) : (
        <>
          {sections.map(({ section, items }) => (
            <View key={section}>
              <Text className="pt-3 text-sm font-semibold uppercase text-neutral-500">
                {storeSectionName(section, language)}
              </Text>
              {rows(items)}
            </View>
          ))}
          {pantryStaples.length > 0 ? (
            <View className="mt-3 rounded-xl bg-neutral-100 px-3 dark:bg-neutral-900">
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: staplesOpen }}
                onPress={() => setStaplesOpen((open) => !open)}
                className="flex-row items-center justify-between py-3"
              >
                <Text className="flex-1 text-base font-medium text-black dark:text-white">
                  {t("shopping.pantryStaples", { count: pantryStaples.length })}
                </Text>
                <Text className="text-base text-neutral-500">{staplesOpen ? "▾" : "▸"}</Text>
              </Pressable>
              {staplesOpen ? rows(pantryStaples) : null}
            </View>
          ) : null}
          <Text className="text-sm text-neutral-500">{t("shopping.pantryStapleHint")}</Text>
        </>
      )}
    </View>
  );
}
