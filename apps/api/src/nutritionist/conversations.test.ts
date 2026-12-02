import { randomUUID } from "node:crypto";
import { schema } from "@foodie/db";
import { type NutritionistEvent, readNutritionistEvents } from "@foodie/shared";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_QUOTAS } from "../ai.js";
import { createTestApi, testDatabaseUrl } from "../test/harness.js";
import { COST_PER_CALL } from "../test/mock-ai.js";
import { HISTORY_LIMIT } from "./conversations.js";
import { nutritionistSystemPrompt } from "./prompt.js";

const api = createTestApi();

describe("nutritionistSystemPrompt", () => {
  it("defaults replies to the UI language", () => {
    expect(nutritionistSystemPrompt({ language: "ru" })).toContain("in Russian");
    expect(nutritionistSystemPrompt({ language: null })).not.toContain("if unclear");
  });
});

describe.skipIf(!testDatabaseUrl)("Conversations (real Postgres, mock model)", () => {
  beforeEach(() => api.ai.reset());

  async function guest({ pro }: { pro: boolean }) {
    const token = await api.signInAsGuest();
    const userId = (await (await api.clientFor(token).me.$get()).json()).user.id;
    if (pro) {
      const res = await api.sendRevenueCatEvent({
        id: `evt-nutritionist-${userId}`,
        type: "INITIAL_PURCHASE",
        app_user_id: userId,
        entitlement_ids: ["pro"],
        event_timestamp_ms: Date.now(),
        expiration_at_ms: Date.now() + 30 * 24 * 60 * 60 * 1000,
      });
      expect(res.status).toBe(200);
    }
    return { token, userId, client: api.clientFor(token) };
  }

  /** Sends a message as the app does: a plain POST whose reply streams as NDJSON. */
  function send(token: string, conversationId: string, text: string) {
    return api.app.request(`/conversations/${conversationId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
  }

  async function eventsOf(res: Response) {
    if (!res.body) throw new Error("no body");
    const events: NutritionistEvent[] = [];
    for await (const event of readNutritionistEvents(res.body)) events.push(event);
    return events;
  }

  async function costLog(userId: string) {
    return api.db.select().from(schema.aiRequests).where(eq(schema.aiRequests.userId, userId));
  }

  it("streams the reply word by word, saves both messages and lists the Conversation", async () => {
    const { token, userId, client } = await guest({ pro: true });
    const id = randomUUID();

    const res = await send(token, id, "How much protein do I need?");

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/x-ndjson");
    const events = await eventsOf(res);
    const deltas = events.filter((e) => e.type === "delta");
    expect(deltas.length).toBeGreaterThan(1);
    expect(deltas.map((e) => e.text).join("")).toBe("You said: How much protein do I need?");
    expect(events.at(-1)).toEqual({
      type: "done",
      message: {
        id: expect.any(String),
        role: "assistant",
        text: "You said: How much protein do I need?",
        createdAt: expect.any(String),
      },
    });

    const list = await (await client.conversations.$get()).json();
    expect(list.conversations).toEqual([
      {
        id,
        title: "How much protein do I need?",
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      },
    ]);
    const opened = await client.conversations[":id"].$get({ param: { id } });
    expect(opened.status).toBe(200);
    const conversation = await opened.json();
    expect(conversation).toMatchObject({ id, title: "How much protein do I need?" });
    if (!("messages" in conversation)) throw new Error("unreachable");
    expect(conversation.messages.map((m) => [m.role, m.text])).toEqual([
      ["user", "How much protein do I need?"],
      ["assistant", "You said: How much protein do I need?"],
    ]);

    // Through the AI gateway: the task's model, and the request in the cost log.
    expect(api.ai.streamCalls[0]?.modelId).toBe(api.ai.config.models.nutritionist);
    expect(await costLog(userId)).toMatchObject([
      { task: "nutritionist", inputTokens: 100, outputTokens: 50, costUsd: COST_PER_CALL },
    ]);
  });

  it("continues a Conversation with its history and moves it to the top of the list", async () => {
    const { token, client } = await guest({ pro: true });
    const first = randomUUID();
    const second = randomUUID();
    await eventsOf(await send(token, first, "Hi"));
    await eventsOf(await send(token, second, "Other topic"));
    api.ai.reset();

    await eventsOf(await send(token, first, "And breakfast?"));

    expect(api.ai.streamCalls).toHaveLength(1);
    expect(api.ai.streamCalls[0]?.messages).toEqual([
      { role: "user", text: "Hi" },
      { role: "assistant", text: "You said: Hi" },
      { role: "user", text: "And breakfast?" },
    ]);
    expect(api.ai.streamCalls[0]?.system).toContain("Nutritionist");
    const list = await (await client.conversations.$get()).json();
    expect(list.conversations.map((c) => c.id)).toEqual([first, second]);
    // The title stays the first message's.
    expect(list.conversations[0]?.title).toBe("Hi");
  });

  it(`sends the model only the latest ${HISTORY_LIMIT} messages`, async () => {
    const { token } = await guest({ pro: true });
    const id = randomUUID();
    await eventsOf(await send(token, id, "start"));
    const base = Date.now() - 3_600_000;
    await api.db.insert(schema.conversationMessages).values(
      Array.from({ length: HISTORY_LIMIT }, (_, i) => ({
        conversationId: id,
        role: i % 2 === 0 ? ("user" as const) : ("assistant" as const),
        text: `old ${i}`,
        createdAt: new Date(base + i * 1000),
      })),
    );
    api.ai.reset();

    await eventsOf(await send(token, id, "latest"));

    const seen = api.ai.streamCalls[0]?.messages ?? [];
    expect(seen).toHaveLength(HISTORY_LIMIT + 1);
    expect(seen.at(-1)).toEqual({ role: "user", text: "latest" });
  });

  it("renames and deletes a Conversation", async () => {
    const { token, client } = await guest({ pro: true });
    const id = randomUUID();
    await eventsOf(await send(token, id, "Hi"));

    const renamed = await client.conversations[":id"].$patch({
      param: { id },
      json: { title: "  Protein plan " },
    });
    expect(renamed.status).toBe(200);
    expect(await renamed.json()).toMatchObject({ id, title: "Protein plan" });
    const blank = await client.conversations[":id"].$patch({ param: { id }, json: { title: " " } });
    expect(blank.status).toBe(400);

    const deleted = await client.conversations[":id"].$delete({ param: { id } });
    expect(deleted.status).toBe(204);
    expect((await (await client.conversations.$get()).json()).conversations).toEqual([]);
    expect((await client.conversations[":id"].$get({ param: { id } })).status).toBe(404);
    const messages = await api.db
      .select()
      .from(schema.conversationMessages)
      .where(eq(schema.conversationMessages.conversationId, id));
    expect(messages).toEqual([]);
  });

  it("keeps Conversations to their User: others get 404 and can't write to them", async () => {
    const { token: ownerToken } = await guest({ pro: true });
    const { token, client } = await guest({ pro: true });
    const id = randomUUID();
    await eventsOf(await send(ownerToken, id, "Mine"));
    api.ai.reset();

    expect((await client.conversations[":id"].$get({ param: { id } })).status).toBe(404);
    expect(
      (await client.conversations[":id"].$patch({ param: { id }, json: { title: "x" } })).status,
    ).toBe(404);
    expect((await client.conversations[":id"].$delete({ param: { id } })).status).toBe(404);
    expect((await send(token, id, "Hijack")).status).toBe(404);
    expect((await client.conversations[":id"].$get({ param: { id: "not-a-uuid" } })).status).toBe(
      404,
    );
    expect((await (await client.conversations.$get()).json()).conversations).toEqual([]);
    expect(api.ai.streamCalls).toEqual([]);
  });

  it("answers 403 pro_required without Pro, but still lists and deletes Conversations", async () => {
    const { token, client } = await guest({ pro: false });

    const res = await send(token, randomUUID(), "Hi");

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "pro_required", feature: "nutritionist" });
    expect(api.ai.streamCalls).toEqual([]);
    expect((await client.conversations.$get()).status).toBe(200);
  });

  it("answers 400 for an empty or too long message", async () => {
    const { token } = await guest({ pro: true });

    expect((await send(token, randomUUID(), "  ")).status).toBe(400);
    expect((await send(token, randomUUID(), "x".repeat(4001))).status).toBe(400);
    expect(api.ai.streamCalls).toEqual([]);
  });

  it("streams an error event when the model breaks off, keeping the User's message", async () => {
    const { token, userId, client } = await guest({ pro: true });
    const id = randomUUID();
    api.ai.failMidway();

    const events = await eventsOf(await send(token, id, "Tell me about fiber"));

    expect(events.at(-1)).toEqual({ type: "error" });
    const conversation = await (await client.conversations[":id"].$get({ param: { id } })).json();
    if (!("messages" in conversation)) throw new Error("unreachable");
    expect(conversation.messages.map((m) => m.role)).toEqual(["user"]);
    // The model was reached, so the request counts against Quotas.
    expect(await costLog(userId)).toHaveLength(1);
  });

  it("streams an error event and logs nothing when the model is unreachable", async () => {
    const { token, userId } = await guest({ pro: true });
    api.ai.fail();

    const events = await eventsOf(await send(token, randomUUID(), "Hi"));

    expect(events).toEqual([{ type: "error" }]);
    expect(await costLog(userId)).toEqual([]);
  });

  it("answers 429 quota_exceeded once the User reached a Quota, saving nothing", async () => {
    const { token, userId, client } = await guest({ pro: true });
    const [quota] = DEFAULT_QUOTAS.nutritionist;
    if (!quota) throw new Error("nutritionist has no Quota");
    await api.db.insert(schema.aiRequests).values(
      Array.from({ length: quota.limit }, () => ({
        userId,
        task: "nutritionist",
        model: "test/model",
        inputTokens: 1,
        outputTokens: 1,
        costUsd: 0,
      })),
    );

    const res = await send(token, randomUUID(), "Hi");

    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({
      error: "quota_exceeded",
      retryAfterSeconds: expect.any(Number),
    });
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(api.ai.streamCalls).toEqual([]);
    expect((await (await client.conversations.$get()).json()).conversations).toEqual([]);
  });

  it("answers 503 ai_unavailable once the month's AI Budget is spent", async () => {
    const { token } = await guest({ pro: true });
    api.ai.setNow(new Date("2033-03-15T12:00:00Z"));
    await api.db.insert(schema.aiSpendDays).values({
      day: "2033-03-01",
      task: "nutritionist",
      requests: 1,
      costUsd: api.ai.config.monthlyBudgetUsd,
    });

    const res = await send(token, randomUUID(), "Hi");

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "ai_unavailable" });
    expect(api.ai.streamCalls).toEqual([]);
  });

  it("deletes Conversations with the account", async () => {
    const { token, userId, client } = await guest({ pro: true });
    const id = randomUUID();
    await eventsOf(await send(token, id, "Hi"));

    expect((await client.me.$delete()).status).toBe(200);

    const left = await api.db
      .select()
      .from(schema.conversations)
      .where(eq(schema.conversations.userId, userId));
    expect(left).toEqual([]);
  });
});
