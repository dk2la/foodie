import type { Nutrition } from "./nutrition.js";
import type { ValidRecipeInput } from "./recipe.js";

// GLOSSARY: Proposal. A change the Nutritionist suggests in a Conversation, applied only when the
// User confirms it (ADR 0006, ADR 0050). Each kind has its content (what the change is, with every
// number computed by code) and its result (what confirming made). New kinds (#73 replace a
// Planned Meal, #74 build a Meal Plan) join the `Proposal` union.

export const PROPOSAL_STATUSES = ["pending", "confirmed", "rejected"] as const;
export type ProposalStatus = (typeof PROPOSAL_STATUSES)[number];

type ProposalOf<Kind extends string, Content, Result> = {
  id: string;
  kind: Kind;
  status: ProposalStatus;
  content: Content;
  /** What confirming made; null until confirmed. */
  result: Result | null;
  createdAt: string;
};

/** A new Personal Recipe, ready to save as it is. */
export type RecipeProposalContent = {
  /** Valid by `recipeInputSchema`, with Ingredients matched to Products. */
  recipe: ValidRecipeInput;
  /** Computed by code from the matched Products (ADR 0006), never by the model. */
  nutrition: {
    perServing: Nutrition;
    /** Names of the Ingredients left out of Nutrition (no Product, quantity or conversion). */
    uncounted: string[];
  };
};

export type RecipeProposal = ProposalOf<
  "create_recipe",
  RecipeProposalContent,
  { recipeId: string }
>;

export type Proposal = RecipeProposal;
export type ProposalKind = Proposal["kind"];

export const PROPOSAL_KINDS = ["create_recipe"] as const satisfies readonly ProposalKind[];
