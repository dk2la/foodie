import { schema } from "@foodie/db";
import { eq, isNull, or, type SQL } from "drizzle-orm";

const { recipes } = schema;

/** Catalog Recipes belong to no Household (ADR 0027). */
export const isCatalogRecipe: SQL = isNull(recipes.householdId);

/** Recipes a Household may see and plan: its Personal Recipes and the Catalog Recipes. */
export function recipeVisibleTo(householdId: string): SQL {
  return or(eq(recipes.householdId, householdId), isCatalogRecipe) as SQL;
}
