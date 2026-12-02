import {
  addDays,
  type MealPlan,
  type MealSlot,
  type PlannedMeal,
  type PlannedMealIngredient,
  type Recipe,
} from "@foodie/shared";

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

/**
 * The week starting on `start` with `meal` as edited: dropped if it moved out of the week, at the
 * end of its Meal Slot if it moved in or to another Meal Slot, in place if only its Servings
 * changed. Unchanged if the week isn't loaded.
 */
export function withChangedPlannedMeal(
  plan: MealPlan | undefined,
  start: string,
  meal: PlannedMeal,
): MealPlan | undefined {
  if (!plan) return plan;
  const before = plan.plannedMeals.find((m) => m.id === meal.id);
  const others = plan.plannedMeals.filter((m) => m.id !== meal.id);
  if (meal.date < start || meal.date > addDays(start, 6)) {
    return before ? { ...plan, plannedMeals: others } : plan;
  }
  const inPlace = before && before.date === meal.date && before.mealSlotId === meal.mealSlotId;
  const position = inPlace
    ? before.position
    : Math.max(
        -1,
        ...others
          .filter((m) => m.date === meal.date && m.mealSlotId === meal.mealSlotId)
          .map((m) => m.position),
      ) + 1;
  return { ...plan, plannedMeals: [...others, { ...meal, position }] };
}

/** The week without the Planned Meal `id`. */
export function withoutPlannedMeal(plan: MealPlan | undefined, id: string): MealPlan | undefined {
  if (!plan?.plannedMeals.some((m) => m.id === id)) return plan;
  return { ...plan, plannedMeals: plan.plannedMeals.filter((m) => m.id !== id) };
}

/**
 * A planned Recipe's Ingredients for Daily Nutrition, from the full Recipe the device has cached
 * (opened on its card); null when it has none, until the Meal Plan is fetched again.
 */
export function plannedIngredients(
  recipe: Pick<Recipe, "ingredientGroups"> | undefined,
): PlannedMealIngredient[] | null {
  if (!recipe) return null;
  return recipe.ingredientGroups.flatMap((g) =>
    g.ingredients.map(({ name, quantity, product }) => ({ name, quantity, product })),
  );
}
