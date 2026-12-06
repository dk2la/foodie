import type { HealthProfile } from "@foodie/api";
import { Stack, useRouter } from "expo-router";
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
import { MultiChoice, SingleChoice } from "@/components/chips";
import { ErrorText, Field, NumberField } from "@/components/form";
import { Button } from "@/components/form-fields";
import { HealthConsent } from "@/components/health-consent";
import { useHealthOptions } from "@/components/health-options";
import { formFromProfile, type HealthForm, inputFromForm } from "@/lib/health-form";
import { deviceAnswers, forgetDeviceAnswers } from "@/lib/onboarding";
import { prefillFromDevice } from "@/lib/onboarding-answers";
import {
  hasCurrentConsent,
  useHealthProfile,
  useProductSearch,
  useSaveHealthProfile,
  useWithdrawConsent,
} from "@/lib/use-health-profile";

export default function HealthProfileScreen() {
  const { t } = useTranslation();
  const router = useRouter();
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
            <Button
              variant="secondary"
              title={t("health.retry")}
              onPress={() => profile.refetch()}
            />
          </View>
        ) : hasCurrentConsent(profile.data) && profile.data ? (
          <HealthProfileForm profile={profile.data} />
        ) : (
          <HealthConsent
            outdated={profile.data !== null}
            declineLabel={t("health.cancel")}
            onDecline={() => router.back()}
          />
        )}
      </ScrollView>
    </>
  );
}

function HealthProfileForm({ profile }: { profile: HealthProfile }) {
  const { t } = useTranslation();
  // Diet and allergies answered in onboarding without consent fill what the profile lacks
  // (ADR 0070); once saved they live in the Health Profile and leave the device.
  const [form, setForm] = useState(() =>
    prefillFromDevice(formFromProfile(profile), deviceAnswers()),
  );
  const [invalid, setInvalid] = useState<string[]>([]);
  const save = useSaveHealthProfile();
  const withdraw = useWithdrawConsent();

  const set =
    <K extends keyof HealthForm>(key: K) =>
    (value: HealthForm[K]) => {
      save.reset();
      setForm((f) => ({ ...f, [key]: value }));
    };
  const options = useHealthOptions();

  const onSave = () => {
    const result = inputFromForm(form);
    setInvalid(result.ok ? [] : result.invalid);
    if (result.ok) save.mutate(result.input, { onSuccess: forgetDeviceAnswers });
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
    <NumberField
      label={t(`health.${key}`)}
      value={form[key]}
      onChange={set(key)}
      invalid={invalid.includes(key)}
      integer={key === "age"}
    />
  );

  return (
    <View className="gap-6">
      <Field label={t("health.sexLabel")}>
        <SingleChoice options={options("sex")} value={form.sex} onChange={set("sex")} />
      </Field>
      {numberField("age")}
      {numberField("heightCm")}
      {numberField("weightKg")}
      {numberField("bodyFatPercent")}
      <Field label={t("health.activityLabel")}>
        <SingleChoice
          options={options("activity")}
          value={form.activityLevel}
          onChange={set("activityLevel")}
        />
      </Field>
      <Field label={t("health.goalLabel")}>
        <SingleChoice options={options("goal")} value={form.goal} onChange={set("goal")} />
      </Field>
      {(form.goal === "lose_weight" || form.goal === "gain_mass") && (
        <Field label={t("health.paceLabel")}>
          <SingleChoice options={options("pace")} value={form.pace} onChange={set("pace")} />
        </Field>
      )}
      <Field label={t("health.dietLabel")}>
        <SingleChoice options={options("diet")} value={form.dietType} onChange={set("dietType")} />
      </Field>
      <Field label={t("health.allergiesLabel")}>
        <MultiChoice
          options={options("allergy")}
          values={form.allergies}
          onChange={set("allergies")}
        />
      </Field>
      <Field label={t("health.redFlagsLabel")} hint={t("health.redFlagsHint")}>
        <MultiChoice
          options={options("redFlag")}
          values={form.redFlags}
          onChange={set("redFlags")}
        />
      </Field>
      <Field label={t("health.dislikedLabel")}>
        <DislikedProducts value={form.dislikedProducts} onChange={set("dislikedProducts")} />
      </Field>

      <View className="gap-2">
        <Button title={t("health.save")} disabled={save.isPending} onPress={onSave} />
        {invalid.length > 0 && <ErrorText>{t("health.invalidNumbers")}</ErrorText>}
        {save.isError && <ErrorText>{t("health.saveFailed")}</ErrorText>}
        {save.isSuccess && (
          <Text className="text-center text-neutral-500">{t("health.saved")}</Text>
        )}
      </View>
      <Button
        variant="destructive"
        title={t("health.withdraw")}
        disabled={withdraw.isPending}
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
