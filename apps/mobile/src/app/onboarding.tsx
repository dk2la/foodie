import type { HealthProfile } from "@foodie/api";
import { Stack, useRouter } from "expo-router";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import { MultiChoice, SingleChoice } from "@/components/chips";
import { ErrorText, Field, NumberField } from "@/components/form";
import { Button } from "@/components/form-fields";
import { HealthConsent } from "@/components/health-consent";
import { useHealthOptions } from "@/components/health-options";
import { LanguagePicker } from "@/components/language-picker";
import {
  EMPTY_FORM,
  formFromProfile,
  type HealthForm,
  inputFromForm,
  mergeAnswers,
} from "@/lib/health-form";
import { track } from "@/lib/observability";
import { finishOnboarding, forgetDeviceAnswers, keepAnswersOnDevice } from "@/lib/onboarding";
import { answersKeptOnDevice } from "@/lib/onboarding-answers";
import {
  hasCurrentConsent,
  useHealthProfile,
  useSaveHealthProfile,
} from "@/lib/use-health-profile";

// First launch: four skippable steps. The answers are Health Profile fields, so they are
// saved only on the last step and only with consent to process health data (ADR 0018).
// Without saving, the diet and allergies stay on the device only (ADR 0070); the rest is dropped.
// No paywall here: the paywall waits for the first use of a Pro feature.

const STEPS = ["language", "goal", "diet", "measurements"] as const;
type Step = (typeof STEPS)[number];

/** The answers each step asks for; skipping a step clears them. */
const STEP_FIELDS: Record<Step, (keyof HealthForm)[]> = {
  language: [],
  goal: ["goal", "pace"],
  diet: ["dietType", "allergies"],
  measurements: ["sex", "age", "heightCm", "weightKg", "activityLevel"],
};

const MEASUREMENTS = ["age", "heightCm", "weightKg"] as const;

export default function OnboardingScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const options = useHealthOptions();
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<HealthForm>(EMPTY_FORM);
  const step = STEPS[index] ?? "measurements";

  const set =
    <K extends keyof HealthForm>(key: K) =>
    (value: HealthForm[K]) =>
      setAnswers((a) => ({ ...a, [key]: value }));
  const next = () => setIndex((i) => Math.min(i + 1, STEPS.length - 1));
  const skip = () => {
    setAnswers((a) => ({ ...a, ...pick(EMPTY_FORM, STEP_FIELDS[step]) }));
    next();
  };
  const done = (saved: boolean) => {
    if (saved) forgetDeviceAnswers();
    else keepAnswersOnDevice(answersKeptOnDevice(answers));
    finishOnboarding();
    track("onboarding_completed", {});
    router.replace("/");
  };

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          headerBackVisible: false,
          gestureEnabled: false,
          title: t("onboarding.step", { current: index + 1, total: STEPS.length }),
        }}
      />
      <ScrollView
        className="flex-1 bg-white dark:bg-black"
        contentContainerClassName="gap-6 p-6 pb-16"
        keyboardShouldPersistTaps="handled"
      >
        {step === "language" && (
          <StepPage title={t("onboarding.languageTitle")} onNext={next} onSkip={skip}>
            <LanguagePicker />
          </StepPage>
        )}
        {step === "goal" && (
          <StepPage title={t("onboarding.goalTitle")} onNext={next} onSkip={skip}>
            <SingleChoice options={options("goal")} value={answers.goal} onChange={set("goal")} />
            {(answers.goal === "lose_weight" || answers.goal === "gain_mass") && (
              <Field label={t("health.paceLabel")}>
                <SingleChoice
                  options={options("pace")}
                  value={answers.pace}
                  onChange={set("pace")}
                />
              </Field>
            )}
          </StepPage>
        )}
        {step === "diet" && (
          <StepPage
            title={t("onboarding.dietTitle")}
            hint={t("onboarding.dietHint")}
            onNext={next}
            onSkip={skip}
          >
            <Field label={t("health.dietLabel")}>
              <SingleChoice
                options={options("diet")}
                value={answers.dietType}
                onChange={set("dietType")}
              />
            </Field>
            <Field label={t("health.allergiesLabel")}>
              <MultiChoice
                options={options("allergy")}
                values={answers.allergies}
                onChange={set("allergies")}
              />
            </Field>
          </StepPage>
        )}
        {step === "measurements" && <Measurements answers={answers} set={set} onDone={done} />}
      </ScrollView>
    </>
  );
}

function Measurements({
  answers,
  set,
  onDone,
}: {
  answers: HealthForm;
  set: <K extends keyof HealthForm>(key: K) => (value: HealthForm[K]) => void;
  onDone: (saved: boolean) => void;
}) {
  const { t } = useTranslation();
  const profile = useHealthProfile();

  return (
    <View className="gap-6">
      <Text className="text-2xl font-semibold text-black dark:text-white">
        {t("onboarding.measurementsTitle")}
      </Text>
      {/* The disclaimer comes before any measurement is entered. */}
      <Text className="text-base text-neutral-600 dark:text-neutral-400">
        {t("health.disclaimer")}
      </Text>
      {profile.isPending ? (
        <ActivityIndicator />
      ) : profile.isError ? (
        <View className="gap-3">
          <ErrorText>{t("health.loadFailed")}</ErrorText>
          <Button variant="secondary" title={t("health.retry")} onPress={() => profile.refetch()} />
          <Button
            variant="secondary"
            title={t("onboarding.continueWithoutSaving")}
            onPress={() => onDone(false)}
          />
        </View>
      ) : hasCurrentConsent(profile.data) && profile.data ? (
        <MeasurementsForm profile={profile.data} answers={answers} set={set} onDone={onDone} />
      ) : (
        <View className="gap-4">
          <Text className="text-base text-neutral-600 dark:text-neutral-400">
            {t("onboarding.consentNeeded")}
          </Text>
          <HealthConsent
            outdated={profile.data !== null}
            declineLabel={t("onboarding.notNow")}
            onDecline={() => onDone(false)}
          />
        </View>
      )}
    </View>
  );
}

function MeasurementsForm({
  profile,
  answers,
  set,
  onDone,
}: {
  profile: HealthProfile;
  answers: HealthForm;
  set: <K extends keyof HealthForm>(key: K) => (value: HealthForm[K]) => void;
  onDone: (saved: boolean) => void;
}) {
  const { t } = useTranslation();
  const options = useHealthOptions();
  const save = useSaveHealthProfile();
  const [invalid, setInvalid] = useState<string[]>([]);

  // Saves every answer given in onboarding over what the Health Profile already holds.
  const saveAnswers = (given: HealthForm) => {
    const result = inputFromForm(mergeAnswers(formFromProfile(profile), given));
    setInvalid(result.ok ? [] : result.invalid);
    if (result.ok) save.mutate(result.input, { onSuccess: () => onDone(true) });
  };

  return (
    <View className="gap-6">
      <Text className="text-base text-neutral-600 dark:text-neutral-400">
        {t("onboarding.measurementsHint")}
      </Text>
      <Field label={t("health.sexLabel")}>
        <SingleChoice options={options("sex")} value={answers.sex} onChange={set("sex")} />
      </Field>
      {MEASUREMENTS.map((key) => (
        <NumberField
          key={key}
          label={t(`health.${key}`)}
          value={answers[key]}
          onChange={set(key)}
          invalid={invalid.includes(key)}
          integer={key === "age"}
        />
      ))}
      <Field label={t("health.activityLabel")}>
        <SingleChoice
          options={options("activity")}
          value={answers.activityLevel}
          onChange={set("activityLevel")}
        />
      </Field>
      <View className="gap-2">
        <Button
          title={t("onboarding.finish")}
          disabled={save.isPending}
          onPress={() => saveAnswers(answers)}
        />
        {invalid.length > 0 && <ErrorText>{t("health.invalidNumbers")}</ErrorText>}
        {save.isError && <ErrorText>{t("health.saveFailed")}</ErrorText>}
        <Button
          variant="secondary"
          title={t("onboarding.skip")}
          disabled={save.isPending}
          onPress={() => saveAnswers({ ...answers, ...pick(EMPTY_FORM, STEP_FIELDS.measurements) })}
        />
        {save.isError && (
          <Button
            variant="secondary"
            title={t("onboarding.continueWithoutSaving")}
            onPress={() => onDone(false)}
          />
        )}
      </View>
    </View>
  );
}

function StepPage({
  title,
  hint,
  onNext,
  onSkip,
  children,
}: {
  title: string;
  hint?: string;
  onNext: () => void;
  onSkip: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <View className="gap-6">
      <Text className="text-2xl font-semibold text-black dark:text-white">{title}</Text>
      {hint && <Text className="text-base text-neutral-600 dark:text-neutral-400">{hint}</Text>}
      {children}
      <View className="gap-2">
        <Button title={t("onboarding.next")} onPress={onNext} />
        <Button variant="secondary" title={t("onboarding.skip")} onPress={onSkip} />
      </View>
    </View>
  );
}

function pick(form: HealthForm, keys: (keyof HealthForm)[]): Partial<HealthForm> {
  return Object.fromEntries(keys.map((key) => [key, form[key]]));
}
