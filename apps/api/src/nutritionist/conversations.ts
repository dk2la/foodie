import { type Db, schema } from "@foodie/db";
import {
  type ConversationMessage,
  type ConversationSummary,
  conversationTitle,
  conversationTitleInput,
  type NutritionistEvent,
  nutritionistEventLine,
  nutritionistMessageInput,
} from "@foodie/shared";
import { zValidator } from "@hono/zod-validator";
import * as Sentry from "@sentry/node";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { type Context, Hono, type MiddlewareHandler } from "hono";
import { stream } from "hono/streaming";
import { z } from "zod";
import { AiBudgetError, AiFailedError, type AiGateway, AiQuotaError } from "../ai.js";
import type { CallerEnv } from "../caller.js";
import { loadNutritionistContext, nutritionistSystemPrompt } from "./prompt.js";
import { nutritionistTools } from "./tools.js";

const { conversations, conversationMessages } = schema;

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
      return c.json({ ...summaryOf(conversation), messages: messages.map(messageOf) }, 200);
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
            tools: nutritionistTools(),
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
          try {
            for await (const delta of reply) {
              replyText += delta;
              await send({ type: "delta", text: delta });
            }
            if (!replyText.trim()) throw new AiFailedError("The Nutritionist replied nothing");
            // A reply the app stopped is saved as far as it got: that is what the User saw.
            const message = await saveMessage(conn, {
              userId,
              conversationId: id,
              role: "assistant",
              text: replyText,
            });
            await send({ type: "done", message });
          } catch (error) {
            if (!(error instanceof AiFailedError)) Sentry.captureException(error);
            await send({ type: "error" });
          }
        });
      },
    );
}

const validId = zValidator("param", z.object({ id: z.uuid() }), (result, c) => {
  if (!result.success) return c.json({ error: "not found" as const }, 404);
});

/** Answers 400 without echoing the submitted text, so Conversations stay out of logs. */
function invalidInput(result: { success: boolean }, c: Context) {
  if (!result.success) return c.json({ error: "invalid_input" as const }, 400);
}

function requireDb(db: Db | null): Db {
  // `authed` already answered 503 when the database is not configured.
  if (!db) throw new Error("database is not configured");
  return db;
}

async function ownConversation(db: Db, userId: string, id: string) {
  const [row] = await db
    .select()
    .from(conversations)
    .where(and(eq(conversations.id, id), eq(conversations.userId, userId)));
  return row ?? null;
}

/** The Conversation's latest `HISTORY_LIMIT` messages, oldest first. */
async function recentMessages(db: Db, conversationId: string) {
  const rows = await db
    .select({ role: conversationMessages.role, text: conversationMessages.text })
    .from(conversationMessages)
    .where(eq(conversationMessages.conversationId, conversationId))
    .orderBy(desc(conversationMessages.createdAt))
    .limit(HISTORY_LIMIT);
  return rows.reverse();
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
  }: { userId: string; conversationId: string; role: "user" | "assistant"; text: string },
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
      .values({ conversationId, role, text, createdAt: at })
      .returning();
    if (!message) throw new Error("The message was not saved");
    return messageOf(message);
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

function messageOf(row: typeof conversationMessages.$inferSelect): ConversationMessage {
  return { id: row.id, role: row.role, text: row.text, createdAt: row.createdAt.toISOString() };
}
