import type { HealthProfile } from "@foodie/api";
import type {
  ActivityLevel,
  Allergy,
  DietType,
  Goal,
  Pace,
  RedFlagCondition,
  Sex,
} from "@foodie/shared";
import { Stack, useRouter } from "expo-router";
import { type ReactNode, useState } from "react";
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
import { MultiChoice, SingleChoice } from "@/components/chips";
import en from "@/i18n/locales/en.json";
import { formFromProfile, type HealthForm, inputFromForm } from "@/lib/health-form";
import {
  hasCurrentConsent,
  useGiveConsent,
  useHealthProfile,
  useProductSearch,
  useSaveHealthProfile,
  useWithdrawConsent,
} from "@/lib/use-health-profile";

// The option values are the keys of the English labels; these annotations make the
// compiler insist on a label for every value the API accepts.
const labels: {
  sex: Record<Sex, string>;
  activity: Record<ActivityLevel, string>;
  goal: Record<Goal, string>;
  pace: Record<Pace, string>;
  diet: Record<DietType, string>;
  allergy: Record<Allergy, string>;
  redFlag: Record<RedFlagCondition, string>;
} = en.health;
const keysOf = <K extends string>(record: Record<K, string>) => Object.keys(record) as K[];

export default function HealthProfileScreen() {
  const { t } = useTranslation();
  const profile = useHealthProfile();

  return (
    <>
      <Stack.Screen options={{ headerShown: true, title: t("health.title") }} />
      <ScrollView
        className="flex-1 bg-white dark:bg-black"
        contentContainerClassName="gap-6 p-6 pb-16"
        keyboardShouldPersistTaps="handled"
      >
        <Text className="text-sm text-neutral-500">{t("health.disclaimer")}</Text>
        {profile.isPending ? (
          <ActivityIndicator />
        ) : profile.isError ? (
          <View className="gap-3">
            <Text className="text-base text-black dark:text-white">{t("health.loadFailed")}</Text>
            <Button label={t("health.retry")} onPress={() => profile.refetch()} />
          </View>
        ) : hasCurrentConsent(profile.data) && profile.data ? (
          <HealthProfileForm profile={profile.data} />
        ) : (
          <Consent outdated={profile.data !== null} />
        )}
      </ScrollView>
    </>
  );
}

function Consent({ outdated }: { outdated: boolean }) {
  const { t } = useTranslation();
  const router = useRouter();
  const giveConsent = useGiveConsent();

  return (
    <View className="gap-4">
      {outdated && (
        <Text className="text-base font-medium text-black dark:text-white">
          {t("health.consentNewVersion")}
        </Text>
      )}
      <Text className="text-base leading-6 text-black dark:text-white">
        {t("health.consentText")}
      </Text>
      <Button
        primary
        label={t("health.consentAgree")}
        busy={giveConsent.isPending}
        onPress={() => giveConsent.mutate(undefined)}
      />
      {giveConsent.isError && <ErrorText>{t("health.saveFailed")}</ErrorText>}
      <Button label={t("health.cancel")} onPress={() => router.back()} />
    </View>
  );
}

function HealthProfileForm({ profile }: { profile: HealthProfile }) {
  const { t } = useTranslation();
  const [form, setForm] = useState(() => formFromProfile(profile));
  const [invalid, setInvalid] = useState<string[]>([]);
  const save = useSaveHealthProfile();
  const withdraw = useWithdrawConsent();

  const set =
    <K extends keyof HealthForm>(key: K) =>
    (value: HealthForm[K]) => {
      save.reset();
      setForm((f) => ({ ...f, [key]: value }));
    };
  const options = <K extends string>(group: keyof typeof labels, values: K[]) =>
    values.map((value) => ({ value, label: t(`health.${group}.${value}` as never) as string }));

  const onSave = () => {
    const result = inputFromForm(form);
    setInvalid(result.ok ? [] : result.invalid);
    if (result.ok) save.mutate(result.input);
  };

  const onWithdraw = () =>
    Alert.alert(t("health.withdrawConfirmTitle"), t("health.withdrawConfirmText"), [
      { text: t("health.cancel"), style: "cancel" },
      {
        text: t("health.withdrawConfirm"),
        style: "destructive",
        onPress: () => withdraw.mutate(undefined),
      },
    ]);

  const numberField = (key: "age" | "heightCm" | "weightKg" | "bodyFatPercent") => (
    <Field label={t(`health.${key}`)}>
      <TextInput
        value={form[key]}
        onChangeText={set(key)}
        keyboardType={key === "age" ? "number-pad" : "decimal-pad"}
        accessibilityLabel={t(`health.${key}`)}
        className={`rounded-xl border px-3 py-2 text-base text-black dark:text-white ${
          invalid.includes(key) ? "border-red-500" : "border-neutral-300 dark:border-neutral-700"
        }`}
      />
    </Field>
  );

  return (
    <View className="gap-6">
      <Field label={t("health.sexLabel")}>
        <SingleChoice
          options={options("sex", keysOf(labels.sex))}
          value={form.sex}
          onChange={set("sex")}
        />
      </Field>
      {numberField("age")}
      {numberField("heightCm")}
      {numberField("weightKg")}
      {numberField("bodyFatPercent")}
      <Field label={t("health.activityLabel")}>
        <SingleChoice
          options={options("activity", keysOf(labels.activity))}
          value={form.activityLevel}
          onChange={set("activityLevel")}
        />
      </Field>
      <Field label={t("health.goalLabel")}>
        <SingleChoice
          options={options("goal", keysOf(labels.goal))}
          value={form.goal}
          onChange={set("goal")}
        />
      </Field>
      {(form.goal === "lose_weight" || form.goal === "gain_mass") && (
        <Field label={t("health.paceLabel")}>
          <SingleChoice
            options={options("pace", keysOf(labels.pace))}
            value={form.pace}
            onChange={set("pace")}
          />
        </Field>
      )}
      <Field label={t("health.dietLabel")}>
        <SingleChoice
          options={options("diet", keysOf(labels.diet))}
          value={form.dietType}
          onChange={set("dietType")}
        />
      </Field>
      <Field label={t("health.allergiesLabel")}>
        <MultiChoice
          options={options("allergy", keysOf(labels.allergy))}
          values={form.allergies}
          onChange={set("allergies")}
        />
      </Field>
      <Field label={t("health.redFlagsLabel")} hint={t("health.redFlagsHint")}>
        <MultiChoice
          options={options("redFlag", keysOf(labels.redFlag))}
          values={form.redFlags}
          onChange={set("redFlags")}
        />
      </Field>
      <Field label={t("health.dislikedLabel")}>
        <DislikedProducts value={form.dislikedProducts} onChange={set("dislikedProducts")} />
      </Field>

      <View className="gap-2">
        <Button primary label={t("health.save")} busy={save.isPending} onPress={onSave} />
        {invalid.length > 0 && <ErrorText>{t("health.invalidNumbers")}</ErrorText>}
        {save.isError && <ErrorText>{t("health.saveFailed")}</ErrorText>}
        {save.isSuccess && (
          <Text className="text-center text-neutral-500">{t("health.saved")}</Text>
        )}
      </View>
      <Button
        destructive
        label={t("health.withdraw")}
        busy={withdraw.isPending}
        onPress={onWithdraw}
      />
      {withdraw.isError && <ErrorText>{t("health.saveFailed")}</ErrorText>}
    </View>
  );
}

/** Disliked Products, picked with Product autocomplete. */
function DislikedProducts({
  value,
  onChange,
}: {
  value: HealthForm["dislikedProducts"];
  onChange: (value: HealthForm["dislikedProducts"]) => void;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const search = useProductSearch(query);
  const chosen = new Set(value.map((p) => p.id));
  const results = (search.data ?? []).filter((p) => !chosen.has(p.id));

  return (
    <View className="gap-2">
      {value.length > 0 && (
        <View className="flex-row flex-wrap gap-2">
          {value.map((p) => (
            <Pressable
              key={p.id}
              accessibilityRole="button"
              accessibilityLabel={t("health.remove", { name: p.name })}
              onPress={() => onChange(value.filter((v) => v.id !== p.id))}
              className="flex-row items-center gap-1 rounded-full bg-neutral-100 px-3 py-1.5 dark:bg-neutral-800"
            >
              <Text className="text-black dark:text-white">{p.name}</Text>
              <Text className="text-neutral-500">×</Text>
            </Pressable>
          ))}
        </View>
      )}
      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder={t("health.dislikedSearch")}
        autoCorrect={false}
        className="rounded-xl border border-neutral-300 px-3 py-2 text-base text-black dark:border-neutral-700 dark:text-white"
      />
      {query.trim().length >= 2 && search.isSuccess && (
        <View className="rounded-xl border border-neutral-200 dark:border-neutral-800">
          {results.length === 0 ? (
            <Text className="px-3 py-2 text-neutral-500">{t("health.dislikedNone")}</Text>
          ) : (
            results.map((p) => (
              <Pressable
                key={p.id}
                accessibilityRole="button"
                onPress={() => {
                  onChange([...value, { id: p.id, name: p.name }]);
                  setQuery("");
                }}
                className="px-3 py-2"
              >
                <Text className="text-black dark:text-white">{p.name}</Text>
              </Pressable>
            ))
          )}
        </View>
      )}
    </View>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <View className="gap-2">
      <Text className="text-sm font-medium uppercase text-neutral-500">{label}</Text>
      {hint && <Text className="text-sm text-neutral-500">{hint}</Text>}
      {children}
    </View>
  );
}

function ErrorText({ children }: { children: ReactNode }) {
  return <Text className="text-center text-red-600">{children}</Text>;
}

function Button({
  label,
  onPress,
  busy = false,
  primary = false,
  destructive = false,
}: {
  label: string;
  onPress: () => void;
  busy?: boolean;
  primary?: boolean;
  destructive?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={busy}
      onPress={onPress}
      className={`items-center rounded-full px-4 py-3 ${
        primary ? "bg-black dark:bg-white" : "border border-neutral-300 dark:border-neutral-700"
      } ${busy ? "opacity-50" : ""}`}
    >
      <Text
        className={`text-base font-medium ${
          primary
            ? "text-white dark:text-black"
            : destructive
              ? "text-red-600"
              : "text-black dark:text-white"
        }`}
      >
        {label}
      </Text>
    </Pressable>
  );
}
