import { type DateRange, type Quantity, type ShoppingList, toIsoDate } from "@foodie/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Chips, Label } from "@/components/form-fields";
import { formatDate, WeekStrip } from "@/components/week-strip";
import { formatAmount } from "@/lib/recipe-card";
import { customRange, quantityText, type RANGE_DAYS, rangeOfDays } from "@/lib/shopping-items";
import { useBuildShoppingList, useShoppingList } from "@/lib/shopping-list";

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
  const day = (date: string) =>
    formatDate(date, i18n.language, { weekday: "short", day: "numeric", month: "short" });
  const format = ({ amount, unit }: Quantity) =>
    `${formatAmount(amount, i18n.language)} ${t(`units.${unit}`)}`;

  return (
    <View className="gap-3">
      <Text className="text-lg font-medium text-black dark:text-white">
        {list.from === list.to ? day(list.from) : `${day(list.from)} – ${day(list.to)}`}
      </Text>
      {list.items.length === 0 ? (
        <Text className="text-base text-neutral-500">{t("shopping.empty")}</Text>
      ) : (
        list.items.map((item) => (
          <View
            key={item.id}
            className="flex-row items-baseline justify-between gap-3 border-b border-neutral-200 py-3 dark:border-neutral-800"
          >
            <Text className="flex-1 text-base text-black dark:text-white">{item.name}</Text>
            <Text className="text-base text-neutral-500">{quantityText(item, format)}</Text>
          </View>
        ))
      )}
    </View>
  );
}
