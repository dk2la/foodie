import type { RecipeInput } from "./recipe.js";
import type { Quantity } from "./units.js";

// An Import Draft: what an Import produced, for the user to review and confirm. It is not a
// Personal Recipe yet and may not be a valid one (e.g. no Steps); confirming sends a
// RecipeInput built from it, usually after the user's edits.

export type ImportDraftIngredient = {
  key: string;
  /** The line as the source wrote it, e.g. "1 ½ cups flour, sifted". */
  line: string;
  name: string;
  /** The matched Product, or null for an unmatched Ingredient (ADR 0005). */
  productId: string | null;
  /** The matched Product's name in the matching language, to show next to the line. */
  productName: string | null;
  quantity: Quantity | null;
  note: string | null;
};

export type ImportDraftContent = {
  source: { url: string; author: string | null };
  title: string;
  description: string;
  /** Null when the source does not say. */
  servings: number | null;
  prepMinutes: number | null;
  cookMinutes: number | null;
  totalMinutes: number | null;
  cuisine: string | null;
  ingredientGroups: { name: string | null; ingredients: ImportDraftIngredient[] }[];
  steps: { text: string; timerSeconds: number | null; ingredientKeys: string[] }[];
};

export type ImportDraft = ImportDraftContent & { id: string; createdAt: string };

/** An Import Draft in the list of drafts awaiting review. */
export type ImportDraftSummary = {
  id: string;
  title: string;
  sourceUrl: string;
  createdAt: string;
};

/** The Recipe the draft describes as it stands; Servings fall back to 1 when the source has none. */
export function importDraftToRecipeInput(draft: ImportDraftContent): RecipeInput {
  return {
    title: draft.title,
    description: draft.description,
    servings: draft.servings ?? 1,
    prepMinutes: draft.prepMinutes,
    cookMinutes: draft.cookMinutes,
    totalMinutes: draft.totalMinutes,
    cuisine: draft.cuisine,
    source: draft.source,
    ingredientGroups: draft.ingredientGroups.map((group) => ({
      name: group.name,
      ingredients: group.ingredients.map(({ key, name, productId, quantity, note }) => ({
        key,
        name,
        productId,
        quantity,
        note,
      })),
    })),
    steps: draft.steps,
  };
}
