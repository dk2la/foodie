import type { DailyTargets, DailyTargetsResult } from "@foodie/shared";

/**
 * What a Meal Plan day shows next to its Daily Nutrition: progress toward the Daily Targets,
 * a prompt to fill in the Health Profile, or totals only.
 */
export type DayTargetsView =
  | { kind: "targets"; targets: DailyTargets }
  | { kind: "fill_in_profile" }
  | { kind: "totals_only" };

/**
 * `profile` is undefined while the Health Profile is not loaded and null before the User
 * consented. No targets on a Red Flag (the User is sent to a doctor, not nudged) or when the
 * Goal is just to cook.
 */
export function dayTargetsView(
  profile: { consented: boolean; dailyTargets: DailyTargetsResult } | null | undefined,
): DayTargetsView {
  if (profile === undefined) return { kind: "totals_only" };
  if (profile === null || !profile.consented) return { kind: "fill_in_profile" };
  const result = profile.dailyTargets;
  switch (result.status) {
    case "ok":
      return { kind: "targets", targets: result.targets };
    case "incomplete":
      return { kind: "fill_in_profile" };
    case "red_flags":
    case "just_cook":
      return { kind: "totals_only" };
  }
}
