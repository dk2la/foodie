import { randomUUID } from "node:crypto";
import { type Db, schema } from "@foodie/db";
import {
  MEAL_PLAN_PROPOSAL_KINDS,
  type MealPlanApplyMode,
  type Proposal,
  type ProposalKind,
  recipeInputSchema,
} from "@foodie/shared";
import { and, eq, gte, inArray, lte, max } from "drizzle-orm";
import { checkProducts, insertRecipe, type Tx, UnknownProductError } from "../recipes.js";
import { rebuildShoppingListIfAffected } from "../shopping-list.js";
import { loadSafety, recipeInputConflicts, type Safety, unplannableRecipeIds } from "./safety.js";

// Proposals (ADR 0061): made by the Nutritionist's tools while a reply streams, saved with the
// reply, and applied only through the confirm endpoint. A new kind adds its content and result
// to `Proposal` in @foodie/shared and its `apply` below.

const { conversations, mealSlots, plannedMeals, proposals } = schema;

type ProposalOfKind<K extends ProposalKind> = Extract<Proposal, { kind: K }>;

/** What a tool proposes: the kind and its content. */
export type ProposalDraft = {
  [K in ProposalKind]: Pick<ProposalOfKind<K>, "kind" | "content">;
}[ProposalKind];

/** A pending Proposal with a new id, before its message is saved. */
export function newProposal(draft: ProposalDraft): Proposal {
  return {
    ...draft,
    id: randomUUID(),
    status: "pending",
    result: null,
    createdAt: new Date().toISOString(),
  } as Proposal;
}

/**
 * What it was made from has changed (a Product or Planned Meal is gone or edited, the Health
 * Profile now rules it out): it can only be rejected.
 */
export class OutdatedProposalError extends Error {}

/** Whom a Proposal is applied for, held to the same safety as when it was made. */
type ApplyScope = {
  householdId: string;
  safety: Safety;
  /** How a Meal Plan goes in; the User picks it when confirming. */
  mode: MealPlanApplyMode;
};

/** What applying each kind of Proposal does, inside the confirming transaction. */
const apply: {
  [K in ProposalKind]: (
    tx: Tx,
    scope: ApplyScope,
    proposal: ProposalOfKind<K>,
  ) => Promise<NonNullable<ProposalOfKind<K>["result"]>>;
} = {
  create_recipe: async (tx, scope, { content }) => ({
    recipeId: await insertSafeRecipe(tx, scope, content.recipe),
  }),
  replace_planned_meal: async (tx, scope, { content }) => {
    const { householdId, safety } = scope;
    let recipeId = content.replacement.id;
    if (recipeId === null) {
      if (!content.newRecipe) throw new Error("A replacement has neither a Recipe nor a new one");
      recipeId = await insertSafeRecipe(tx, scope, content.newRecipe.recipe);
    } else if (
      (await unplannableRecipeIds(tx, householdId, [recipeId], safety.restrictions)).size
    ) {
      throw new OutdatedProposalError();
    }
    // Only the Planned Meal it was proposed on: not moved, resized, re-planned or removed since.
    const { plannedMeal } = content;
    const now = new Date();
    const [row] = await tx
      .update(plannedMeals)
      .set({ recipeId, changedAt: now, updatedAt: now })
      .where(
        and(
          eq(plannedMeals.id, content.plannedMealId),
          eq(plannedMeals.householdId, householdId),
          eq(plannedMeals.recipeId, plannedMeal.recipe.id),
          eq(plannedMeals.date, plannedMeal.date),
          eq(plannedMeals.mealSlotId, plannedMeal.mealSlot.id),
          eq(plannedMeals.servings, plannedMeal.servings),
        ),
      )
      .returning({ id: plannedMeals.id });
    if (!row) throw new OutdatedProposalError();
    // The Shopping List follows the new Recipe (ADR 0065).
    await rebuildShoppingListIfAffected(tx, householdId, [plannedMeal.date]);
    return { plannedMealId: row.id, recipeId };
  },
  build_meal_plan: async (tx, { householdId, safety, mode }, { content }) => {
    const { from, to } = content;
    const meals = content.days.flatMap((d) => d.meals.map((m) => ({ ...m, date: d.date })));
    const slotIds = [...new Set(meals.map((m) => m.mealSlotId))];
    const slots = await tx
      .select({ id: mealSlots.id })
      .from(mealSlots)
      .where(and(eq(mealSlots.householdId, householdId), inArray(mealSlots.id, slotIds)));
    const recipeIds = meals.map((m) => m.recipe.id);
    if (
      slots.length !== slotIds.length ||
      (await unplannableRecipeIds(tx, householdId, recipeIds, safety.restrictions)).size
    ) {
      throw new OutdatedProposalError();
    }
    const inRange = and(
      eq(plannedMeals.householdId, householdId),
      gte(plannedMeals.date, from),
      lte(plannedMeals.date, to),
    );
    if (mode === "replace") await tx.delete(plannedMeals).where(inRange);
    // Each goes at the end of its Meal Slot on its date.
    const last = await tx
      .select({
        date: plannedMeals.date,
        mealSlotId: plannedMeals.mealSlotId,
        position: max(plannedMeals.position),
      })
      .from(plannedMeals)
      .where(inRange)
      .groupBy(plannedMeals.date, plannedMeals.mealSlotId);
    const next = new Map(last.map((l) => [`${l.date}/${l.mealSlotId}`, (l.position ?? -1) + 1]));
    const rows = meals.map((m) => {
      const key = `${m.date}/${m.mealSlotId}`;
      const position = next.get(key) ?? 0;
      next.set(key, position + 1);
      return {
        id: randomUUID(),
        householdId,
        mealSlotId: m.mealSlotId,
        recipeId: m.recipe.id,
        date: m.date,
        servings: m.servings,
        position,
      };
    });
    await tx.insert(plannedMeals).values(rows);
    // The Shopping List follows the new Planned Meals (ADR 0065); every day of the range has some.
    await rebuildShoppingListIfAffected(
      tx,
      householdId,
      content.days.map((d) => d.date),
    );
    return { mode, plannedMealIds: rows.map((r) => r.id) };
  },
};

/** Saves a proposed Recipe as a Personal Recipe, if it still fits the User's diet and allergies. */
async function insertSafeRecipe(tx: Tx, { householdId, safety }: ApplyScope, input: unknown) {
  const recipe = recipeInputSchema.parse(input);
  await checkProducts(tx, recipe);
  if ((await recipeInputConflicts(tx, recipe, safety.restrictions)).length) {
    throw new OutdatedProposalError();
  }
  return (await insertRecipe(tx, householdId, recipe)).id;
}

export type DecideResult =
  | { status: "ok"; proposal: Proposal }
  | { status: "not_found" }
  /** Confirmed or rejected before. */
  | { status: "already_decided"; proposal: Proposal }
  /** The data it was made from changed (`OutdatedProposalError`): it can only be rejected. */
  | { status: "outdated" };

type Target = { userId: string; householdId: string; conversationId: string; proposalId: string };

/**
 * Confirms a pending Proposal of the User's Conversation and applies it for their Household, in
 * one transaction: it is applied once, even when confirmed twice at the same time. It is held to
 * the Health Profile as it is then, read in the transaction once the Proposal is claimed (ADR 0064).
 */
export async function confirmProposal(
  db: Db,
  target: Target,
  mode: MealPlanApplyMode = "add",
): Promise<DecideResult> {
  try {
    return await db.transaction(async (tx) => {
      const [row] = await tx
        .update(proposals)
        .set({ status: "confirmed", decidedAt: new Date() })
        .where(pendingOf(tx, target))
        .returning();
      if (!row) return undecidable(tx, target);
      const scope = {
        householdId: target.householdId,
        safety: await loadSafety(tx, target.userId),
        mode,
      };
      const applied = await applyProposal(tx, scope, proposalOf(row));
      await tx
        .update(proposals)
        .set({ result: applied.result })
        .where(eq(proposals.id, applied.id));
      return { status: "ok", proposal: applied };
    });
  } catch (error) {
    if (error instanceof UnknownProductError || error instanceof OutdatedProposalError) {
      return { status: "outdated" };
    }
    throw error;
  }
}

/** The Proposal applied, with its result. */
async function applyProposal(tx: Tx, scope: ApplyScope, proposal: Proposal): Promise<Proposal> {
  // A Red Flag added since it was made: the Meal Plan is not changed for them (ADR 0047).
  const changesPlan = (MEAL_PLAN_PROPOSAL_KINDS as readonly ProposalKind[]).includes(proposal.kind);
  if (changesPlan && scope.safety.redFlags.length) throw new OutdatedProposalError();
  switch (proposal.kind) {
    case "create_recipe":
      return { ...proposal, result: await apply.create_recipe(tx, scope, proposal) };
    case "replace_planned_meal":
      return { ...proposal, result: await apply.replace_planned_meal(tx, scope, proposal) };
    case "build_meal_plan":
      return { ...proposal, result: await apply.build_meal_plan(tx, scope, proposal) };
  }
}

/** Rejects a pending Proposal of the User's Conversation; nothing else changes. */
export async function rejectProposal(db: Db, target: Target): Promise<DecideResult> {
  const [row] = await db
    .update(proposals)
    .set({ status: "rejected", decidedAt: new Date() })
    .where(pendingOf(db, target))
    .returning();
  return row ? { status: "ok", proposal: proposalOf(row) } : undecidable(db, target);
}

function ownedBy(db: Pick<Db, "select">, { userId, conversationId, proposalId }: Target) {
  return and(
    eq(proposals.id, proposalId),
    eq(proposals.conversationId, conversationId),
    inArray(
      proposals.conversationId,
      db
        .select({ id: conversations.id })
        .from(conversations)
        .where(and(eq(conversations.id, conversationId), eq(conversations.userId, userId))),
    ),
  );
}

function pendingOf(db: Pick<Db, "select">, target: Target) {
  return and(ownedBy(db, target), eq(proposals.status, "pending"));
}

async function undecidable(db: Pick<Db, "select">, target: Target): Promise<DecideResult> {
  const [row] = await db.select().from(proposals).where(ownedBy(db, target));
  return row ? { status: "already_decided", proposal: proposalOf(row) } : { status: "not_found" };
}

export function proposalOf(row: typeof proposals.$inferSelect): Proposal {
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    content: row.content,
    result: row.result,
    createdAt: row.createdAt.toISOString(),
  } as Proposal;
}

/** How a Proposal reads in the history the model sees, so it knows what came of it. */
export function proposalNote(proposal: Proposal): string {
  switch (proposal.kind) {
    case "create_recipe":
      return `[Proposed Recipe "${proposal.content.recipe.title}": ${proposal.status}]`;
    case "replace_planned_meal": {
      const { plannedMeal, replacement } = proposal.content;
      return `[Proposed replacing "${plannedMeal.recipe.title}" on ${plannedMeal.date} with "${replacement.title}": ${proposal.status}]`;
    }
    case "build_meal_plan": {
      const { from, to, days } = proposal.content;
      const count = days.reduce((n, d) => n + d.meals.length, 0);
      const how = proposal.result
        ? `, ${proposal.result.mode === "add" ? "added" : "replacing what was planned"}`
        : "";
      return `[Proposed a Meal Plan for ${from} to ${to} (${count} Planned Meals): ${proposal.status}${how}]`;
    }
  }
}
