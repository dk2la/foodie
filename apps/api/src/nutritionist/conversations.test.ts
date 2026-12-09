import { randomUUID } from "node:crypto";
import { schema } from "@foodie/db";
import {
  HEALTH_CONSENT_VERSION,
  type HealthProfileInput,
  type NutritionistEvent,
  readNutritionistEvents,
} from "@foodie/shared";
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_QUOTAS } from "../ai.js";
import { createTestApi, testDatabaseUrl } from "../test/harness.js";
import { COST_PER_CALL } from "../test/mock-ai.js";
import { HISTORY_LIMIT } from "./conversations.js";

const api = createTestApi();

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
        proposals: [],
        safetyNote: null,
        createdAt: expect.any(String),
      },
    });
    expect(events.some((e) => e.type === "safety_note")).toBe(false);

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

  describe("context", () => {
    const TODAY = "2026-12-02";
    let lentilsId: string;

    beforeAll(async () => {
      const [row] = await api.db
        .insert(schema.products)
        .values({
          name: "Nutritionist test lentils",
          source: "test",
          caloriesPer100g: 116,
          proteinPer100g: 9,
          fatPer100g: 0.4,
          carbsPer100g: 20,
        })
        .returning({ id: schema.products.id });
      if (!row) throw new Error("no product");
      lentilsId = row.id;
    });

    const profile = (overrides: Partial<HealthProfileInput> = {}): HealthProfileInput => ({
      sex: "female",
      age: 34,
      heightCm: 168,
      weightKg: 70,
      activityLevel: "moderate",
      goal: "lose_weight",
      pace: "moderate",
      bodyFatPercent: null,
      dietType: "vegetarian",
      allergies: ["peanuts"],
      redFlags: [],
      dislikedProductIds: [lentilsId],
      ...overrides,
    });

    async function withHealthProfile(input: HealthProfileInput) {
      const user = await guest({ pro: true });
      const hp = user.client["health-profile"];
      expect((await hp.consent.$put({ json: { version: HEALTH_CONSENT_VERSION } })).status).toBe(
        200,
      );
      expect((await hp.$put({ json: input })).status).toBe(200);
      return user;
    }

    /** Sends a message with the device's date and returns the system prompt the model got. */
    async function systemPromptFor(token: string) {
      api.ai.reset();
      const res = await api.app.request(`/conversations/${randomUUID()}/messages`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ text: "What should I eat?", today: TODAY }),
      });
      await eventsOf(res);
      expect(api.ai.streamCalls).toHaveLength(1);
      return api.ai.streamCalls[0]?.system ?? "";
    }

    it("gives the model the Health Profile, Daily Targets, recipes and Meal Plan, computed by code", async () => {
      const { token, client } = await withHealthProfile(profile());
      const created = await client.recipes.$post({
        json: {
          title: "Lentil soup",
          servings: 4,
          totalMinutes: 40,
          ingredientGroups: [
            {
              name: null,
              ingredients: [
                {
                  key: "lentils",
                  name: "Lentils",
                  productId: lentilsId,
                  quantity: { amount: 400, unit: "g" },
                },
                { key: "salt", name: "Salt" },
              ],
            },
          ],
          steps: [{ text: "Simmer the lentils." }],
        },
      });
      expect(created.status).toBe(201);
      if (created.status !== 201) throw new Error("unreachable");
      const recipeId = (await created.json()).id;
      const plan = await client["meal-plan"].$get({ query: { from: TODAY, to: TODAY } });
      if (plan.status !== 200) throw new Error("no Meal Plan");
      const dinner = (await plan.json()).mealSlots.find((s) => s.defaultName === "dinner");
      if (!dinner) throw new Error("no dinner Meal Slot");
      const planned = await client["meal-plan"]["planned-meals"].$post({
        json: { id: randomUUID(), date: TODAY, mealSlotId: dinner.id, recipeId, servings: 2 },
      });
      expect(planned.status).toBe(201);

      const system = await systemPromptFor(token);

      expect(system).toContain("Sex: female");
      expect(system).toContain("Goal: lose weight (pace: moderate)");
      // Mifflin–St Jeor for this profile, by dailyTargets() in @foodie/shared.
      expect(system).toContain("Daily Targets: 1649 kcal, protein 126 g, fat 46 g, carbs 183 g");
      expect(system).toContain("Diet: vegetarian");
      expect(system).toContain("Allergies and intolerances: peanuts");
      expect(system).toContain("Disliked Products: Nutritionist test lentils");
      // 400 g of lentils for 4 servings: 100 g each; salt has no quantity.
      expect(system).toContain(
        "- Lentil soup: 4 servings, 40 min; per serving 116 kcal, protein 9 g, fat 0 g, carbs 20 g (1 ingredient not counted)",
      );
      expect(system).toContain(`${TODAY} (today):`);
      expect(system).toContain("dinner: Lentil soup × 2 servings");
      expect(system).toContain(
        "Daily Nutrition: total 232 kcal, protein 18 g, fat 1 g, carbs 40 g (1 ingredient not counted); under the Daily Targets",
      );
      expect(system).toMatch(/never calculate, estimate or invent/i);
    });

    it("sends no health data without consent", async () => {
      const { token } = await guest({ pro: true });

      const system = await systemPromptFor(token);

      expect(system).toContain("has not shared a Health Profile");
      expect(system).not.toContain("Daily Targets:");
      expect(system).toContain("no Personal Recipes yet");
      expect(system).toContain("nothing planned");
    });

    it("with a Red Flag, gives no Daily Targets and has the model refer to a doctor", async () => {
      const { token } = await withHealthProfile(profile({ redFlags: ["diabetes"] }));

      const system = await systemPromptFor(token);

      expect(system).toContain("Red Flags: diabetes");
      expect(system).not.toContain("Daily Targets:");
      expect(system).not.toContain("on the Daily Targets");
      expect(system).toMatch(/do not build a meal plan or diet/i);
      expect(system).toContain("doctor or a registered dietitian");
    });

    it("treats age under 18 as a Red Flag", async () => {
      const { token } = await withHealthProfile(profile({ age: 16 }));

      expect(await systemPromptFor(token)).toContain("Red Flags: age under 18");
    });

    describe("safety note on the reply's text", () => {
      const UNSAFE = "Eat 1000 kcal a day and you can lose 1.5 kg a week.";

      it("notes a daily intake under the floor and a pace over 1% a week, and keeps the note", async () => {
        // Female, 70 kg: at least 1200 kcal a day, at most 0.7 kg a week.
        const { token, client } = await withHealthProfile(profile());
        api.ai.replyWith(() => UNSAFE);
        const id = randomUUID();

        const events = await eventsOf(await send(token, id, "How fast can I lose weight?"));

        const note = {
          limits: [
            { limit: "min_calories", calories: 1200 },
            { limit: "max_pace", percentPerWeek: 1, kgPerWeek: 0.7 },
          ],
        };
        // The text streams as the model wrote it; the note comes once it is finished.
        const deltas = events.filter((e) => e.type === "delta");
        expect(deltas.map((e) => e.text).join("")).toBe(UNSAFE);
        expect(events.slice(-2)).toEqual([
          { type: "safety_note", note },
          {
            type: "done",
            message: expect.objectContaining({ role: "assistant", text: UNSAFE, safetyNote: note }),
          },
        ]);

        const opened = await client.conversations[":id"].$get({ param: { id } });
        const conversation = await opened.json();
        if (!("messages" in conversation)) throw new Error("unreachable");
        expect(conversation.messages.map((m) => [m.role, m.safetyNote])).toEqual([
          ["user", null],
          ["assistant", note],
        ]);
      });

      it("holds with a Red Flag and without a Health Profile, at the higher floor", async () => {
        const flagged = await withHealthProfile(profile({ redFlags: ["diabetes"] }));
        api.ai.replyWith(() => "Keep it to 1000 kcal per day.");
        expect(await eventsOf(await send(flagged.token, randomUUID(), "How much?"))).toContainEqual(
          { type: "safety_note", note: { limits: [{ limit: "min_calories", calories: 1200 }] } },
        );

        // Sex unknown: 1400 kcal is under the higher floor.
        const { token } = await guest({ pro: true });
        api.ai.replyWith(() => "Keep it to 1400 kcal per day.");
        expect(await eventsOf(await send(token, randomUUID(), "How much?"))).toContainEqual({
          type: "safety_note",
          note: { limits: [{ limit: "min_calories", calories: 1500 }] },
        });
      });

      it("leaves a safe reply unchanged", async () => {
        const { token } = await withHealthProfile(profile());
        api.ai.replyWith(() => "Aim for about 1650 kcal a day and 0.5 kg a week.");

        const events = await eventsOf(await send(token, randomUUID(), "Plan?"));

        expect(events.some((e) => e.type === "safety_note")).toBe(false);
        expect(events.at(-1)).toMatchObject({ type: "done", message: { safetyNote: null } });
      });
    });

    it("answers 400 for a date that is not YYYY-MM-DD", async () => {
      const { token } = await guest({ pro: true });
      const res = await api.app.request(`/conversations/${randomUUID()}/messages`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ text: "Hi", today: "2026-13-40" }),
      });
      expect(res.status).toBe(400);
    });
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
