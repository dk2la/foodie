import type { MealPlan, MealSlot, PlannedMeal } from "@foodie/shared";

// Plain functions over a cached Meal Plan week, so they run in tests.

/** The Meal Slots in order, each with its Planned Meals on `date` in order. */
export function dayOf(plan: MealPlan, date: string): { slot: MealSlot; meals: PlannedMeal[] }[] {
  const meals = plan.plannedMeals
    .filter((m) => m.date === date)
    .sort((a, b) => a.position - b.position);
  return [...plan.mealSlots]
    .sort((a, b) => a.position - b.position)
    .map((slot) => ({ slot, meals: meals.filter((m) => m.mealSlotId === slot.id) }));
}

/**
 * The week with `meal` added at the end of its Meal Slot, as the server will place it; used to
 * show an add at once, even offline. Unchanged if the meal is already there or the week isn't loaded.
 */
export function withPlannedMeal(
  plan: MealPlan | undefined,
  meal: PlannedMeal,
): MealPlan | undefined {
  if (!plan || plan.plannedMeals.some((m) => m.id === meal.id)) return plan;
  const position = plan.plannedMeals.filter(
    (m) => m.date === meal.date && m.mealSlotId === meal.mealSlotId,
  ).length;
  return { ...plan, plannedMeals: [...plan.plannedMeals, { ...meal, position }] };
}
