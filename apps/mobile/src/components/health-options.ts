import type {
  ActivityLevel,
  Allergy,
  DietType,
  Goal,
  Pace,
  RedFlagCondition,
  Sex,
} from "@foodie/shared";
import { useTranslation } from "react-i18next";
import en from "@/i18n/locales/en.json";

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

type Labels = typeof labels;

/** Translated chip options for a Health Profile field, e.g. `options("diet")`. */
export function useHealthOptions() {
  const { t } = useTranslation();
  return <G extends keyof Labels>(group: G) =>
    (Object.keys(labels[group]) as (keyof Labels[G] & string)[]).map((value) => ({
      value,
      label: t(`health.${group}.${value}` as never) as string,
    }));
}
