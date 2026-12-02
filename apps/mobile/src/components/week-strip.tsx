import Ionicons from "@expo/vector-icons/Ionicons";
import { addDays, toIsoDate, weekDates, weekStart } from "@foodie/shared";
import { useTranslation } from "react-i18next";
import { Pressable, Text, View } from "react-native";

/** Formats an ISO date in the UI language; the date is a calendar day, so UTC keeps it as is. */
export function formatDate(date: string, language: string, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat(language, { ...options, timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );
}

/** A week of days to pick one from, with arrows to the previous and next week. */
export function WeekStrip({
  selected,
  onSelect,
}: {
  selected: string;
  onSelect: (date: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const today = toIsoDate();
  const days = weekDates(weekStart(selected));
  const first = days[0] ?? selected;
  const last = days[6] ?? selected;

  return (
    <View className="gap-2">
      <View className="flex-row items-center justify-between">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("plan.previousWeek")}
          hitSlop={12}
          onPress={() => onSelect(addDays(selected, -7))}
        >
          <Ionicons name="chevron-back" size={22} color="#737373" />
        </Pressable>
        <Text className="text-base font-medium text-black dark:text-white">
          {`${formatDate(first, i18n.language, { day: "numeric", month: "short" })} – ${formatDate(
            last,
            i18n.language,
            { day: "numeric", month: "short" },
          )}`}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("plan.nextWeek")}
          hitSlop={12}
          onPress={() => onSelect(addDays(selected, 7))}
        >
          <Ionicons name="chevron-forward" size={22} color="#737373" />
        </Pressable>
      </View>
      <View className="flex-row justify-between">
        {days.map((day) => {
          const isSelected = day === selected;
          return (
            <Pressable
              key={day}
              accessibilityRole="button"
              accessibilityState={{ selected: isSelected }}
              accessibilityLabel={formatDate(day, i18n.language, {
                weekday: "long",
                day: "numeric",
                month: "long",
              })}
              onPress={() => onSelect(day)}
              className={`w-11 items-center gap-1 rounded-2xl py-2 ${
                isSelected ? "bg-black dark:bg-white" : ""
              }`}
            >
              <Text
                className={`text-xs ${isSelected ? "text-white dark:text-black" : "text-neutral-500"}`}
              >
                {formatDate(day, i18n.language, { weekday: "short" })}
              </Text>
              <Text
                className={`text-base font-medium ${
                  isSelected
                    ? "text-white dark:text-black"
                    : day === today
                      ? "text-blue-600"
                      : "text-black dark:text-white"
                }`}
              >
                {formatDate(day, i18n.language, { day: "numeric" })}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
