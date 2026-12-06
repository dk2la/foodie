import { type Db, schema } from "@foodie/db";
import {
  type Allergy,
  type DietaryConflict,
  type DietaryRestrictions,
  type DietType,
  dietaryConflict,
  healthProfileFilters,
  type RedFlag,
  type RedFlagCondition,
  redFlags,
  type Sex,
  safeMinimumCalories,
  type ValidRecipeInput,
} from "@foodie/shared";
import { and, inArray } from "drizzle-orm";
import { loadHealthProfile } from "../health-profile.js";
import { recipeVisibleTo } from "../recipe-access.js";
import { recipeFiltersWhere } from "../recipe-filters.js";
import type { Tx } from "../recipes.js";

// What code holds every Proposal to, when made and again when confirmed (ADR 0064, ADR 0047):
// no Meal Plan change on a Red Flag, and no Recipe that breaks the User's diet or allergies, by
// the Products' diet and allergen facts (ADR 0040). The prompt asks the model for the same;
// this is what makes it so.

const { products, recipes } = schema;

export type Safety = {
  /** With any, nothing that changes the Meal Plan is proposed or applied. */
  redFlags: RedFlag[];
  /** The Health Profile's diet and allergies; null without one (no consent). */
  restrictions: DietaryRestrictions | null;
  /** No day of a proposed Meal Plan may have fewer calories. */
  minimumDayCalories: number;
};

type HealthFacts = {
  sex: Sex | null;
  age: number | null;
  redFlags: readonly RedFlagCondition[];
  dietType: DietType | null;
  allergies: Allergy[];
};

export function safetyOf(health: HealthFacts | null): Safety {
  if (!health)
    return { redFlags: [], restrictions: null, minimumDayCalories: safeMinimumCalories(null) };
  return {
    redFlags: redFlags(health),
    restrictions: { dietType: health.dietType, allergies: health.allergies },
    minimumDayCalories: safeMinimumCalories(health.sex),
  };
}

export async function loadSafety(db: Pick<Db, "select">, userId: string): Promise<Safety> {
  return safetyOf(await loadHealthProfile(db, userId));
}

type Reader = Db | Tx;

/** The Ingredients of a new Recipe that break the User's diet or allergies, and why. */
export async function recipeInputConflicts(
  db: Reader,
  recipe: ValidRecipeInput,
  restrictions: DietaryRestrictions | null,
): Promise<{ name: string; conflict: DietaryConflict }[]> {
  const filters = healthProfileFilters(restrictions);
  const ingredients = recipe.ingredientGroups.flatMap((g) => g.ingredients);
  const ids = [...new Set(ingredients.flatMap((i) => (i.productId ? [i.productId] : [])))];
  const facts = new Map(
    (ids.length
      ? await db
          .select({ id: products.id, diet: products.diet, allergens: products.allergens })
          .from(products)
          .where(inArray(products.id, ids))
      : []
    ).map((p) => [p.id, p]),
  );
  return ingredients.flatMap((i) => {
    const conflict = dietaryConflict((i.productId && facts.get(i.productId)) || null, filters);
    return conflict ? [{ name: i.name, conflict }] : [];
  });
}

/**
 * Those of `recipeIds` the Household can't plan (not its Personal Recipes nor Catalog Recipes)
 * or that break the User's diet or allergies, as the Recipe filters judge it (ADR 0040).
 */
export async function unplannableRecipeIds(
  db: Reader,
  householdId: string,
  recipeIds: readonly string[],
  restrictions: DietaryRestrictions | null,
): Promise<Set<string>> {
  const ids = [...new Set(recipeIds)];
  if (!ids.length) return new Set();
  const fine = await db
    .select({ id: recipes.id })
    .from(recipes)
    .where(
      and(
        inArray(recipes.id, ids),
        recipeVisibleTo(householdId),
        recipeFiltersWhere(healthProfileFilters(restrictions)),
      ),
    );
  const passing = new Set(fine.map((r) => r.id));
  return new Set(ids.filter((id) => !passing.has(id)));
}

/** A conflict as the model reads it, so it can pick another Product or Recipe. */
export function conflictText(name: string, conflict: DietaryConflict): string {
  switch (conflict.kind) {
    case "unknown":
      return `${name}: Foodie can't tell whether it fits the user's diet and allergies (no matching Product with known facts); give a productQuery that matches a Product, or leave it out`;
    case "diet":
      return `${name}: not ${conflict.diet}`;
    case "allergens":
      return `${name}: contains ${conflict.allergens.join(", ").replaceAll("_", " ")}`;
  }
}
