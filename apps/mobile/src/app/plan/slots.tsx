import Ionicons from "@expo/vector-icons/Ionicons";
import { MEAL_SLOT_NAME_MAX, type MealSlot, toIsoDate, weekStart } from "@foodie/shared";
import { Stack } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { Button } from "@/components/form-fields";
import { mealSlotName, useMealPlanWeek } from "@/lib/meal-plan";
import {
  movedMealSlot,
  useAddMealSlot,
  useRemoveMealSlot,
  useRenameMealSlot,
  useReorderMealSlots,
} from "@/lib/meal-slots";

const inputClass =
  "flex-1 rounded-xl border border-neutral-300 px-3 py-2.5 text-base text-black dark:border-neutral-700 dark:text-white";

/** The Household renames, adds, reorders and removes its Meal Slots (online only, ADR 0041). */
export default function MealSlotsScreen() {
  const { t } = useTranslation();
  const week = useMealPlanWeek(weekStart(toIsoDate()));
  const add = useAddMealSlot();
  const reorder = useReorderMealSlots();
  const [newName, setNewName] = useState("");
  const slots = [...(week.data?.mealSlots ?? [])].sort((a, b) => a.position - b.position);
  const failed = () => Alert.alert(t("mealSlotsEdit.failed"));

  const addSlot = () => {
    const name = newName.trim();
    if (!name) return;
    add.mutate(name, { onSuccess: () => setNewName(""), onError: failed });
  };

  return (
    <>
      <Stack.Screen
        options={{ headerShown: true, presentation: "modal", title: t("mealSlotsEdit.title") }}
      />
      {week.isPending ? (
        <ActivityIndicator className="mt-8" />
      ) : week.isError ? (
        <View className="items-center gap-3 p-6">
          <Text className="text-base text-black dark:text-white">{t("plan.loadFailed")}</Text>
          <Button variant="secondary" title={t("recipes.retry")} onPress={() => week.refetch()} />
        </View>
      ) : (
        <ScrollView
          className="flex-1 bg-white dark:bg-black"
          contentContainerClassName="gap-3 p-4 pb-8"
          keyboardShouldPersistTaps="handled"
        >
          {slots.map((slot, index) => (
            <SlotRow
              key={slot.id}
              slot={slot}
              others={slots.filter((s) => s.id !== slot.id)}
              onMove={(by) =>
                reorder.mutate(
                  movedMealSlot(
                    slots.map((s) => s.id),
                    index,
                    by,
                  ),
                  { onError: failed },
                )
              }
              isFirst={index === 0}
              isLast={index === slots.length - 1}
            />
          ))}
          <View className="mt-4 flex-row items-center gap-2">
            <TextInput
              className={inputClass}
              placeholder={t("mealSlotsEdit.newPlaceholder")}
              placeholderTextColor="#a3a3a3"
              maxLength={MEAL_SLOT_NAME_MAX}
              value={newName}
              onChangeText={setNewName}
              onSubmitEditing={addSlot}
              returnKeyType="done"
            />
            <Button
              title={t("mealSlotsEdit.add")}
              onPress={addSlot}
              disabled={!newName.trim() || add.isPending}
            />
          </View>
        </ScrollView>
      )}
    </>
  );
}

function SlotRow({
  slot,
  others,
  onMove,
  isFirst,
  isLast,
}: {
  slot: MealSlot;
  others: MealSlot[];
  onMove: (by: number) => void;
  isFirst: boolean;
  isLast: boolean;
}) {
  const { t } = useTranslation();
  const rename = useRenameMealSlot();
  const remove = useRemoveMealSlot();
  const shown = mealSlotName(slot, t);
  const [name, setName] = useState(shown);
  /** The number of Planned Meals in the Meal Slot while asking what to do with them. */
  const [asking, setAsking] = useState<number | null>(null);
  const failed = () => Alert.alert(t("mealSlotsEdit.failed"));

  const saveName = () => {
    const trimmed = name.trim();
    if (!trimmed || trimmed === shown) return setName(shown);
    rename.mutate({ id: slot.id, name: trimmed }, { onError: failed });
  };

  const removeSlot = (choice: { plannedMeals?: "delete" | "move"; to?: string } = {}) =>
    remove.mutate(
      { id: slot.id, ...choice },
      {
        onSuccess: (result) => setAsking(result.status === "ask" ? result.plannedMeals : null),
        onError: failed,
      },
    );

  const iconButton = (
    icon: keyof typeof Ionicons.glyphMap,
    label: string,
    onPress: () => void,
    disabled = false,
  ) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={8}
      onPress={onPress}
      className={disabled ? "opacity-30" : ""}
    >
      <Ionicons name={icon} size={22} color="#737373" />
    </Pressable>
  );

  return (
    <View className="gap-3 rounded-2xl border border-neutral-200 p-3 dark:border-neutral-800">
      <View className="flex-row items-center gap-3">
        <TextInput
          className={inputClass}
          accessibilityLabel={t("mealSlotsEdit.name")}
          maxLength={MEAL_SLOT_NAME_MAX}
          value={name}
          onChangeText={setName}
          onEndEditing={saveName}
          returnKeyType="done"
        />
        {iconButton("chevron-up", t("mealSlotsEdit.moveUp"), () => onMove(-1), isFirst)}
        {iconButton("chevron-down", t("mealSlotsEdit.moveDown"), () => onMove(1), isLast)}
        {iconButton(
          "trash-outline",
          t("mealSlotsEdit.remove", { slot: shown }),
          () => removeSlot(),
          others.length === 0 || remove.isPending,
        )}
      </View>
      {asking !== null ? (
        <View className="gap-2">
          <Text className="text-base text-black dark:text-white">
            {t("mealSlotsEdit.hasPlannedMeals", { count: asking })}
          </Text>
          {others.map((other) => (
            <Button
              key={other.id}
              variant="secondary"
              title={t("mealSlotsEdit.moveTo", { slot: mealSlotName(other, t) })}
              onPress={() => removeSlot({ plannedMeals: "move", to: other.id })}
            />
          ))}
          <Button
            variant="destructive"
            title={t("mealSlotsEdit.deleteThem")}
            onPress={() => removeSlot({ plannedMeals: "delete" })}
          />
          <Button variant="secondary" title={t("profile.cancel")} onPress={() => setAsking(null)} />
        </View>
      ) : null}
    </View>
  );
}
