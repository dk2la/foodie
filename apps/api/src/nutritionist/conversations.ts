import { type Db, schema } from "@foodie/db";
import {
  type ConversationMessage,
  type ConversationSummary,
  conversationTitle,
  conversationTitleInput,
  MEAL_PLAN_APPLY_MODES,
  type NutritionistEvent,
  nutritionistEventLine,
  nutritionistMessageInput,
  type Proposal,
  replySafetyNote,
  type SafetyNote,
} from "@foodie/shared";
import { zValidator } from "@hono/zod-validator";
import * as Sentry from "@sentry/node";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { type Context, Hono, type MiddlewareHandler } from "hono";
import { stream } from "hono/streaming";
import { z } from "zod";
import { AiBudgetError, AiFailedError, type AiGateway, AiQuotaError } from "../ai.js";
import type { CallerEnv } from "../caller.js";
import { requireDb } from "../require-db.js";
import { loadNutritionistContext, nutritionistSystemPrompt } from "./prompt.js";
import {
  confirmProposal,
  type DecideResult,
  newProposal,
  proposalNote,
  proposalOf,
  rejectProposal,
} from "./proposals.js";
import { safetyOf } from "./safety.js";
import { nutritionistTools } from "./tools.js";

const { conversations, conversationMessages, proposals } = schema;

/** How many of a Conversation's latest messages the model sees: bounds the cost of long ones. */
export const HISTORY_LIMIT = 40;

/** What the Nutritionist routes need. */
export type NutritionistDeps = {
  /** `proGuard(...)("nutritionist")`: talking to the Nutritionist is Pro. */
  requirePro: MiddlewareHandler<CallerEnv>;
  /** Null without OPENROUTER_API_KEY: sending a message answers 503. */
  ai: AiGateway | null;
};

/**
 * The caller's Conversations with the Nutritionist (personal data of the User, ADR 0007).
 * Listing, reading, renaming and deleting are open to everyone, so a User who lost Pro still
 * sees and can delete their Conversations; sending a message needs Pro.
 */
export function conversationsRoutes(
  db: Db | null,
  authed: MiddlewareHandler<CallerEnv>,
  { requirePro, ai }: NutritionistDeps,
) {
  return new Hono<CallerEnv>()
    .use(authed)
    .get("/", async (c) => {
      const rows = await requireDb(db)
        .select()
        .from(conversations)
        .where(eq(conversations.userId, c.var.caller.userId))
        .orderBy(desc(conversations.updatedAt));
      return c.json({ conversations: rows.map(summaryOf) }, 200);
    })
    .get("/:id", validId, async (c) => {
      const conn = requireDb(db);
      const { id } = c.req.valid("param");
      const conversation = await ownConversation(conn, c.var.caller.userId, id);
      if (!conversation) return c.json({ error: "not found" as const }, 404);
      const messages = await conn
        .select()
        .from(conversationMessages)
        .where(eq(conversationMessages.conversationId, id))
        .orderBy(asc(conversationMessages.createdAt));
      const proposed = await proposalsByMessage(
        conn,
        messages.map((m) => m.id),
      );
      return c.json(
        {
          ...summaryOf(conversation),
          messages: messages.map((m) => messageOf(m, proposed.get(m.id) ?? [])),
        },
        200,
      );
    })
    .patch("/:id", validId, zValidator("json", conversationTitleInput, invalidInput), async (c) => {
      const { id } = c.req.valid("param");
      const [row] = await requireDb(db)
        .update(conversations)
        .set({ title: c.req.valid("json").title, updatedAt: new Date() })
        .where(and(eq(conversations.id, id), eq(conversations.userId, c.var.caller.userId)))
        .returning();
      if (!row) return c.json({ error: "not found" as const }, 404);
      return c.json(summaryOf(row), 200);
    })
    .delete("/:id", validId, async (c) => {
      // Messages go with it (ON DELETE CASCADE).
      const deleted = await requireDb(db)
        .delete(conversations)
        .where(
          and(
            eq(conversations.id, c.req.valid("param").id),
            eq(conversations.userId, c.var.caller.userId),
          ),
        )
        .returning({ id: conversations.id });
      if (deleted.length === 0) return c.json({ error: "not found" as const }, 404);
      return c.body(null, 204);
    })
    .post(
      "/:id/messages",
      validId,
      requirePro,
      zValidator("json", nutritionistMessageInput, invalidInput),
      async (c) => {
        // Sends the User's message and streams the Nutritionist's reply as NDJSON
        // (`NutritionistEvent` per line). An unknown id starts a new Conversation with that id.
        const conn = requireDb(db);
        if (!ai) return c.json({ error: "ai is not configured" as const }, 503);
        const { userId } = c.var.caller;
        const { id } = c.req.valid("param");
        const { text, today = new Date().toISOString().slice(0, 10) } = c.req.valid("json");

        const [existing] = await conn
          .select({ userId: conversations.userId })
          .from(conversations)
          .where(eq(conversations.id, id));
        if (existing && existing.userId !== userId) {
          return c.json({ error: "not found" as const }, 404);
        }
        const history = existing ? await recentMessages(conn, id) : [];
        // Assembled by code before the model is called, Red Flags included (ADR 0047).
        const context = await loadNutritionistContext(conn, {
          userId,
          householdId: c.var.caller.householdId,
          today,
        });

        // Proposals the reply makes, in order; streamed as they come and saved with the reply.
        const proposed: Proposal[] = [];
        let reply: AsyncIterable<string>;
        try {
          reply = await ai.streamText({
            userId,
            task: "nutritionist",
            system: nutritionistSystemPrompt(context),
            messages: [
              ...history.map((m) => ({ role: m.role, content: m.text })),
              { role: "user" as const, content: text },
            ],
            tools: nutritionistTools({
              db: conn,
              householdId: c.var.caller.householdId,
              language: context.language ?? "en",
              today,
              safety: safetyOf(context.health),
              dailyTargets:
                context.health?.dailyTargets.status === "ok"
                  ? context.health.dailyTargets.targets
                  : null,
              propose: (draft) => {
                const proposal = newProposal(draft);
                proposed.push(proposal);
                return proposal;
              },
            }),
            maxSteps: MAX_STEPS,
            abortSignal: c.req.raw.signal,
          });
        } catch (error) {
          if (error instanceof AiBudgetError) {
            return c.json({ error: "ai_unavailable" as const }, 503);
          }
          if (error instanceof AiQuotaError) {
            const retryAfterSeconds = error.retryAfterSeconds;
            return c.json({ error: "quota_exceeded" as const, retryAfterSeconds }, 429, {
              "Retry-After": String(retryAfterSeconds),
            });
          }
          throw error;
        }

        // Saved once the limits let it through, so a refused message leaves no trace.
        await saveMessage(conn, { userId, conversationId: id, role: "user", text });

        c.header("Content-Type", "application/x-ndjson; charset=utf-8");
        c.header("Cache-Control", "no-cache");
        return stream(c, async (out) => {
          const send = (event: NutritionistEvent) => out.write(nutritionistEventLine(event));
          let replyText = "";
          let sentProposals = 0;
          // A tool runs between deltas: its Proposal goes out before the text that follows it.
          const sendProposals = async () => {
            for (const proposal of proposed.slice(sentProposals)) {
              sentProposals += 1;
              await send({ type: "proposal", proposal });
            }
          };
          try {
            for await (const delta of reply) {
              await sendProposals();
              replyText += delta;
              await send({ type: "delta", text: delta });
            }
            await sendProposals();
            if (!replyText.trim() && !proposed.length) {
              throw new AiFailedError("The Nutritionist replied nothing");
            }
            // The finished text is held to the safe limits by code (ADR 0006): it isn't held
            // back while it streams, so a breach gets a note after it, saved with the reply.
            const safetyNote = replySafetyNote(replyText, {
              sex: context.health?.sex ?? null,
              weightKg: context.health?.weightKg ?? null,
            });
            if (safetyNote) await send({ type: "safety_note", note: safetyNote });
            // A reply the app stopped is saved as far as it got: that is what the User saw.
            const message = await saveMessage(conn, {
              userId,
              conversationId: id,
              role: "assistant",
              text: replyText,
              proposals: proposed,
              safetyNote,
            });
            await send({ type: "done", message });
          } catch (error) {
            if (!(error instanceof AiFailedError)) Sentry.captureException(error);
            await send({ type: "error" });
          }
        });
      },
    )
    .post(
      "/:id/proposals/:proposalId/confirm",
      validProposalId,
      zValidator(
        "query",
        // How a Meal Plan goes in: next to what is planned (default) or instead of it.
        z.object({ mode: z.enum(MEAL_PLAN_APPLY_MODES).optional() }),
        invalidInput,
      ),
      async (c) => {
        // Applies the Proposal: the only way one changes anything (ADR 0061). Needs no Pro: the
        // model is not called, and a Proposal exists only because the User had Pro.
        const { id, proposalId } = c.req.valid("param");
        const { userId, householdId } = c.var.caller;
        return decided(
          c,
          await confirmProposal(
            requireDb(db),
            { userId, householdId, conversationId: id, proposalId },
            c.req.valid("query").mode,
          ),
        );
      },
    )
    .post("/:id/proposals/:proposalId/reject", validProposalId, async (c) => {
      const { id, proposalId } = c.req.valid("param");
      const { userId, householdId } = c.var.caller;
      return decided(
        c,
        await rejectProposal(requireDb(db), {
          userId,
          householdId,
          conversationId: id,
          proposalId,
        }),
      );
    });
}

/** The answer to confirming or rejecting a Proposal. */
function decided(c: Context, result: DecideResult) {
  switch (result.status) {
    case "ok":
      return c.json({ proposal: result.proposal }, 200);
    case "already_decided":
      return c.json({ error: "already_decided" as const, proposal: result.proposal }, 409);
    case "outdated":
      return c.json({ error: "outdated" as const }, 409);
    case "not_found":
      return c.json({ error: "not found" as const }, 404);
  }
}

/**
 * Model calls in one reply: enough to look up Recipes, call a tool (again, if its input was
 * invalid), then comment on its Proposal.
 */
const MAX_STEPS = 5;

const validId = zValidator("param", z.object({ id: z.uuid() }), (result, c) => {
  if (!result.success) return c.json({ error: "not found" as const }, 404);
});

const validProposalId = zValidator(
  "param",
  z.object({ id: z.uuid(), proposalId: z.uuid() }),
  (result, c) => {
    if (!result.success) return c.json({ error: "not found" as const }, 404);
  },
);

/** Answers 400 without echoing the submitted text, so Conversations stay out of logs. */
function invalidInput(result: { success: boolean }, c: Context) {
  if (!result.success) return c.json({ error: "invalid_input" as const }, 400);
}

async function ownConversation(db: Db, userId: string, id: string) {
  const [row] = await db
    .select()
    .from(conversations)
    .where(and(eq(conversations.id, id), eq(conversations.userId, userId)));
  return row ?? null;
}

/**
 * The Conversation's latest `HISTORY_LIMIT` messages, oldest first, each followed by a note on
 * the Proposals it made, so the model knows which were confirmed.
 */
async function recentMessages(db: Db, conversationId: string) {
  const rows = await db
    .select({
      id: conversationMessages.id,
      role: conversationMessages.role,
      text: conversationMessages.text,
    })
    .from(conversationMessages)
    .where(eq(conversationMessages.conversationId, conversationId))
    .orderBy(desc(conversationMessages.createdAt))
    .limit(HISTORY_LIMIT);
  const proposed = await proposalsByMessage(
    db,
    rows.map((r) => r.id),
  );
  return rows.reverse().map(({ role, text, id }) => ({
    role,
    text: [text, ...(proposed.get(id) ?? []).map(proposalNote)].filter(Boolean).join("\n"),
  }));
}

/** The Proposals of these messages, by message id, in the order they were made. */
async function proposalsByMessage(db: Db, messageIds: string[]): Promise<Map<string, Proposal[]>> {
  const byMessage = new Map<string, Proposal[]>();
  if (!messageIds.length) return byMessage;
  const rows = await db
    .select()
    .from(proposals)
    .where(inArray(proposals.messageId, messageIds))
    .orderBy(asc(proposals.createdAt));
  for (const row of rows) {
    byMessage.set(row.messageId, [...(byMessage.get(row.messageId) ?? []), proposalOf(row)]);
  }
  return byMessage;
}

/**
 * Adds a message to the User's Conversation, creating it (titled after the message) if new,
 * and moves it to the top of the list.
 */
async function saveMessage(
  db: Db,
  {
    userId,
    conversationId,
    role,
    text,
    proposals: proposed = [],
    safetyNote = null,
  }: {
    userId: string;
    conversationId: string;
    role: "user" | "assistant";
    text: string;
    proposals?: Proposal[];
    safetyNote?: SafetyNote | null;
  },
): Promise<ConversationMessage> {
  const at = new Date();
  return db.transaction(async (tx) => {
    const [owned] = await tx
      .insert(conversations)
      .values({
        id: conversationId,
        userId,
        title: conversationTitle(text),
        createdAt: at,
        updatedAt: at,
      })
      .onConflictDoUpdate({
        target: conversations.id,
        set: { updatedAt: at },
        setWhere: sql`${conversations.userId} = ${userId}`,
      })
      .returning({ id: conversations.id });
    if (!owned) throw new Error("The Conversation belongs to another User");
    const [message] = await tx
      .insert(conversationMessages)
      .values({ conversationId, role, text, safetyNote, createdAt: at })
      .returning();
    if (!message) throw new Error("The message was not saved");
    if (proposed.length) {
      await tx.insert(proposals).values(
        proposed.map((p) => ({
          id: p.id,
          conversationId,
          messageId: message.id,
          kind: p.kind,
          status: p.status,
          content: p.content,
          result: p.result,
          createdAt: new Date(p.createdAt),
        })),
      );
    }
    return messageOf(message, proposed);
  });
}

function summaryOf(row: typeof conversations.$inferSelect): ConversationSummary {
  return {
    id: row.id,
    title: row.title,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function messageOf(
  row: typeof conversationMessages.$inferSelect,
  proposed: Proposal[],
): ConversationMessage {
  return {
    id: row.id,
    role: row.role,
    text: row.text,
    proposals: proposed,
    safetyNote: row.safetyNote ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}
