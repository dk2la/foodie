import { randomUUID } from "node:crypto";
import { type Db, schema } from "@foodie/db";
import { type Proposal, type ProposalKind, recipeInputSchema } from "@foodie/shared";
import { and, eq, inArray } from "drizzle-orm";
import { checkProducts, insertRecipe, type Tx, UnknownProductError } from "../recipes.js";

// Proposals (ADR 0050): made by the Nutritionist's tools while a reply streams, saved with the
// reply, and applied only through the confirm endpoint. A new kind adds its content and result
// to `Proposal` in @foodie/shared and its `apply` below.

const { conversations, proposals } = schema;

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

/** What applying each kind of Proposal does, inside the confirming transaction. */
const apply: {
  [K in ProposalKind]: (
    tx: Tx,
    householdId: string,
    proposal: ProposalOfKind<K>,
  ) => Promise<NonNullable<ProposalOfKind<K>["result"]>>;
} = {
  create_recipe: async (tx, householdId, { content }) => {
    const recipe = recipeInputSchema.parse(content.recipe);
    await checkProducts(tx, recipe);
    return { recipeId: (await insertRecipe(tx, householdId, recipe)).id };
  },
};

export type DecideResult =
  | { status: "ok"; proposal: Proposal }
  | { status: "not_found" }
  /** Confirmed or rejected before. */
  | { status: "already_decided"; proposal: Proposal }
  /** The data it was made from changed (a Product is gone): it can only be rejected. */
  | { status: "outdated" };

type Target = { userId: string; householdId: string; conversationId: string; proposalId: string };

/**
 * Confirms a pending Proposal of the User's Conversation and applies it for their Household, in
 * one transaction: it is applied once, even when confirmed twice at the same time.
 */
export async function confirmProposal(db: Db, target: Target): Promise<DecideResult> {
  try {
    return await db.transaction(async (tx) => {
      const [row] = await tx
        .update(proposals)
        .set({ status: "confirmed", decidedAt: new Date() })
        .where(pendingOf(tx, target))
        .returning();
      if (!row) return undecidable(tx, target);
      const proposal = proposalOf(row);
      const result = await apply[proposal.kind](tx, target.householdId, proposal);
      await tx.update(proposals).set({ result }).where(eq(proposals.id, proposal.id));
      return { status: "ok", proposal: { ...proposal, result } };
    });
  } catch (error) {
    if (error instanceof UnknownProductError) return { status: "outdated" };
    throw error;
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
  }
}
