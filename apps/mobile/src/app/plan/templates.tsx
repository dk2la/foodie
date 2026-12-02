import Ionicons from "@expo/vector-icons/Ionicons";
import {
  addDays,
  PLAN_TEMPLATE_NAME_MAX,
  type PlanTemplate,
  type PlanTemplateApplyMode,
  toIsoDate,
  weekStart,
} from "@foodie/shared";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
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
import { Button, Chips, Label } from "@/components/form-fields";
import { WeekStrip } from "@/components/week-strip";
import {
  useApplyPlanTemplate,
  useDeletePlanTemplate,
  usePlanTemplates,
  useRenamePlanTemplate,
  useSavePlanTemplate,
} from "@/lib/plan-templates";

const inputClass =
  "flex-1 rounded-xl border border-neutral-300 px-3 py-2.5 text-base text-black dark:border-neutral-700 dark:text-white";

/**
 * Plan Templates (online only, ADR 0053): save a date range of the Meal Plan as a template, and
 * apply, rename or delete the saved ones. `date` is the day open in the Plan tab.
 */
export default function PlanTemplatesScreen() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ date?: string }>();
  const date = params.date ?? toIsoDate();
  const templates = usePlanTemplates();

  return (
    <>
      <Stack.Screen
        options={{ headerShown: true, presentation: "modal", title: t("planTemplates.title") }}
      />
      <ScrollView
        className="flex-1 bg-white dark:bg-black"
        contentContainerClassName="gap-6 p-4 pb-10"
        keyboardShouldPersistTaps="handled"
      >
        <SaveTemplate date={date} />
        {templates.isPending ? (
          <ActivityIndicator />
        ) : templates.isError ? (
          <View className="items-center gap-3">
            <Text className="text-base text-black dark:text-white">
              {t("planTemplates.loadFailed")}
            </Text>
            <Button
              variant="secondary"
              title={t("recipes.retry")}
              onPress={() => templates.refetch()}
            />
          </View>
        ) : templates.data.length === 0 ? (
          <Text className="text-base text-neutral-500">{t("planTemplates.empty")}</Text>
        ) : (
          templates.data.map((template) => (
            <TemplateRow key={template.id} template={template} date={date} />
          ))
        )}
      </ScrollView>
    </>
  );
}

/** Saves a date range (the week of `date` to start with) under a name. */
function SaveTemplate({ date }: { date: string }) {
  const { t } = useTranslation();
  const save = useSavePlanTemplate();
  const [name, setName] = useState("");
  const [from, setFrom] = useState(() => weekStart(date));
  const [to, setTo] = useState(() => addDays(weekStart(date), 6));
  const valid = name.trim() !== "" && from <= to;

  const submit = () =>
    save.mutate(
      { name: name.trim(), from, to },
      {
        onSuccess: (result) => {
          if (result === "nothing planned") Alert.alert(t("planTemplates.nothingPlanned"));
          else setName("");
        },
        onError: () => Alert.alert(t("planTemplates.failed")),
      },
    );

  return (
    <View className="gap-3">
      <Text className="text-lg font-medium text-black dark:text-white">
        {t("planTemplates.saveTitle")}
      </Text>
      <TextInput
        className={inputClass}
        accessibilityLabel={t("planTemplates.name")}
        placeholder={t("planTemplates.name")}
        placeholderTextColor="#a3a3a3"
        maxLength={PLAN_TEMPLATE_NAME_MAX}
        value={name}
        onChangeText={setName}
        returnKeyType="done"
      />
      <Label>{t("shopping.from")}</Label>
      <WeekStrip selected={from} onSelect={setFrom} />
      <Label>{t("shopping.to")}</Label>
      <WeekStrip selected={to} onSelect={setTo} />
      <Button
        title={t("planTemplates.save")}
        onPress={submit}
        disabled={!valid || save.isPending}
      />
    </View>
  );
}

function TemplateRow({ template, date }: { template: PlanTemplate; date: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const rename = useRenamePlanTemplate();
  const remove = useDeletePlanTemplate();
  const apply = useApplyPlanTemplate();
  const [name, setName] = useState(template.name);
  const [applying, setApplying] = useState(false);
  const [start, setStart] = useState(date);
  const [mode, setMode] = useState<PlanTemplateApplyMode>("add");
  const failed = () => Alert.alert(t("planTemplates.failed"));

  const saveName = () => {
    const trimmed = name.trim();
    if (!trimmed || trimmed === template.name) return setName(template.name);
    rename.mutate({ id: template.id, name: trimmed }, { onError: failed });
  };

  const confirmDelete = () =>
    Alert.alert(t("planTemplates.deleteTitle"), template.name, [
      { text: t("profile.cancel"), style: "cancel" },
      {
        text: t("planTemplates.delete"),
        style: "destructive",
        onPress: () => remove.mutate(template.id, { onError: failed }),
      },
    ]);

  const applyTemplate = () =>
    apply.mutate(
      { id: template.id, start, mode },
      {
        onSuccess: ({ added }) => {
          Alert.alert(t("planTemplates.applied", { count: added }));
          router.back();
        },
        onError: failed,
      },
    );

  return (
    <View className="gap-3 rounded-2xl border border-neutral-200 p-3 dark:border-neutral-800">
      <View className="flex-row items-center gap-3">
        <TextInput
          className={inputClass}
          accessibilityLabel={t("planTemplates.name")}
          maxLength={PLAN_TEMPLATE_NAME_MAX}
          value={name}
          onChangeText={setName}
          onEndEditing={saveName}
          returnKeyType="done"
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("planTemplates.delete")}
          hitSlop={8}
          onPress={confirmDelete}
          disabled={remove.isPending}
        >
          <Ionicons name="trash-outline" size={22} color="#737373" />
        </Pressable>
      </View>
      <Text className="text-sm text-neutral-500">
        {`${t("planTemplates.days", { count: template.days })} · ${t("planTemplates.meals", {
          count: template.meals,
        })}`}
      </Text>
      {applying ? (
        <View className="gap-3">
          <Label>{t("planTemplates.start")}</Label>
          <WeekStrip selected={start} onSelect={setStart} />
          <Chips
            options={[
              { value: "add" as const, label: t("planTemplates.modeAdd") },
              { value: "replace" as const, label: t("planTemplates.modeReplace") },
            ]}
            selected={mode}
            onSelect={setMode}
          />
          <Button
            title={t("planTemplates.apply")}
            onPress={applyTemplate}
            disabled={apply.isPending}
          />
          <Button
            variant="secondary"
            title={t("profile.cancel")}
            onPress={() => setApplying(false)}
          />
        </View>
      ) : (
        <Button
          variant="secondary"
          title={t("planTemplates.apply")}
          onPress={() => setApplying(true)}
        />
      )}
    </View>
  );
}
