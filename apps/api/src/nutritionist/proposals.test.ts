import { randomUUID } from "node:crypto";
import { schema } from "@foodie/db";
import {
  type Conversation,
  type NutritionistEvent,
  type Proposal,
  readNutritionistEvents,
} from "@foodie/shared";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestApi, testDatabaseUrl } from "../test/harness.js";
import { AFTER_TOOL_REPLY } from "../test/mock-ai.js";
import type { ProposedRecipe } from "./tools.js";

const api = createTestApi();

describe.skipIf(!testDatabaseUrl)("Proposals: create a Recipe (real Postgres, mock model)", () => {
  let productId: string;

  beforeAll(async () => {
    const [row] = await api.db
      .insert(schema.products)
      .values({
        name: "Quuxberry",
        source: "test",
        caloriesPer100g: 200,
        proteinPer100g: 10,
        fatPer100g: 5,
        carbsPer100g: 30,
      })
      .returning({ id: schema.products.id });
    if (!row) throw new Error("no product");
    productId = row.id;
  });

  beforeEach(() => api.ai.reset());

  const proposed = (overrides: Partial<ProposedRecipe> = {}): ProposedRecipe => ({
    title: "Quuxberry bowl",
    description: "A bright bowl.",
    servings: 2,
    prepMinutes: 10,
    cookMinutes: 5,
    difficulty: "easy",
    cuisine: null,
    tags: ["Lunch"],
    ingredients: [
      { name: "Quuxberries", amount: 300, unit: "g", note: null, productQuery: "quuxberry" },
      { name: "Salt", amount: null, unit: null, note: "to taste", productQuery: "" },
    ],
    steps: [{ text: "Mix everything.", timerSeconds: null }],
    ...overrides,
  });

  async function proUser() {
    const token = await api.signInAsGuest();
    const userId = (await (await api.clientFor(token).me.$get()).json()).user.id;
    const res = await api.sendRevenueCatEvent({
      id: `evt-proposals-${userId}`,
      type: "INITIAL_PURCHASE",
      app_user_id: userId,
      entitlement_ids: ["pro"],
      event_timestamp_ms: Date.now(),
      expiration_at_ms: Date.now() + 30 * 24 * 60 * 60 * 1000,
    });
    expect(res.status).toBe(200);
    return { token, client: api.clientFor(token) };
  }

  function request(token: string, path: string, body?: unknown) {
    return api.app.request(path, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  async function send(token: string, conversationId: string, text: string) {
    const res = await request(token, `/conversations/${conversationId}/messages`, { text });
    expect(res.status).toBe(200);
    if (!res.body) throw new Error("no body");
    const events: NutritionistEvent[] = [];
    for await (const event of readNutritionistEvents(res.body)) events.push(event);
    return events;
  }

  async function conversation(token: string, id: string) {
    const res = await api.app.request(`/conversations/${id}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(200);
    return (await res.json()) as Conversation;
  }

  async function recipeCount(token: string) {
    const res = await api.clientFor(token).recipes.$get({ query: {} });
    if (res.status !== 200) throw new Error(`recipes: ${res.status}`);
    return (await res.json()).recipes.length;
  }

  /** Has the model propose `recipe` and returns the Proposal the reply made. */
  async function propose(token: string, id: string, recipe = proposed()) {
    api.ai.replyWith(() => ({
      text: "Try this.",
      toolCall: { toolName: "create_recipe", input: recipe },
    }));
    const events = await send(token, id, "Give me a quick lunch recipe");
    const proposal = events.flatMap((e) => (e.type === "proposal" ? [e.proposal] : []))[0];
    if (!proposal) throw new Error(`no proposal in ${JSON.stringify(events)}`);
    return { proposal, events };
  }

  const decide = (token: string, id: string, proposal: Proposal, action: "confirm" | "reject") =>
    request(token, `/conversations/${id}/proposals/${proposal.id}/${action}`);

  it("streams a pending Proposal with Products matched and Nutrition computed by code, changing nothing", async () => {
    const { token } = await proUser();
    const id = randomUUID();

    const { proposal, events } = await propose(token, id);

    expect(proposal).toMatchObject({ kind: "create_recipe", status: "pending", result: null });
    if (proposal.kind !== "create_recipe") throw new Error("not a Recipe");
    const { recipe, nutrition } = proposal.content;
    expect(recipe.title).toBe("Quuxberry bowl");
    expect(recipe.totalMinutes).toBe(15);
    expect(recipe.tags).toEqual(["lunch"]);
    const [berries, salt] = recipe.ingredientGroups[0]?.ingredients ?? [];
    expect(berries).toMatchObject({ productId, quantity: { amount: 300, unit: "g" } });
    expect(salt).toMatchObject({ productId: null, quantity: null });
    // 300 g for 2 servings: 150 g each of 200 kcal, 10 g protein, 5 g fat, 30 g carbs per 100 g.
    expect(nutrition).toEqual({
      perServing: { calories: 300, protein: 15, fat: 7.5, carbs: 45 },
      uncounted: ["Salt"],
    });
    // The model got the computed numbers back, then commented.
    expect(api.ai.toolResults).toHaveLength(1);
    expect(JSON.stringify(api.ai.toolResults[0])).toContain('"calories":300');
    const done = events.at(-1);
    if (done?.type !== "done") throw new Error("not done");
    expect(done.message.text).toBe(`Try this.\n\n${AFTER_TOOL_REPLY}`);
    expect(done.message.proposals).toEqual([proposal]);

    // Saved with the message; no Recipe yet.
    const saved = await conversation(token, id);
    expect(saved.messages.map((m) => m.proposals)).toEqual([[], [proposal]]);
    expect(await recipeCount(token)).toBe(0);
  });

  it("confirming creates the Personal Recipe once", async () => {
    const { token, client } = await proUser();
    const id = randomUUID();
    const { proposal } = await propose(token, id);

    const res = await decide(token, id, proposal, "confirm");

    expect(res.status).toBe(200);
    const confirmed = ((await res.json()) as { proposal: Proposal }).proposal;
    expect(confirmed).toMatchObject({ id: proposal.id, status: "confirmed" });
    const recipeId = confirmed.kind === "create_recipe" ? confirmed.result?.recipeId : null;
    if (!recipeId) throw new Error("no recipe");
    const recipe = await client.recipes[":id"].$get({ param: { id: recipeId } });
    expect(recipe.status).toBe(200);
    const body = await recipe.json();
    if (!("ingredientGroups" in body)) throw new Error("unreachable");
    expect(body.title).toBe("Quuxberry bowl");
    expect(body.ingredientGroups[0]?.ingredients[0]?.product?.id).toBe(productId);

    const again = await decide(token, id, proposal, "confirm");
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ error: "already_decided" });
    expect((await decide(token, id, proposal, "reject")).status).toBe(409);
    expect(await recipeCount(token)).toBe(1);
    expect((await conversation(token, id)).messages[1]?.proposals[0]).toEqual(confirmed);
  });

  it("rejecting changes nothing and the Proposal can't be confirmed after", async () => {
    const { token } = await proUser();
    const id = randomUUID();
    const { proposal } = await propose(token, id);

    const res = await decide(token, id, proposal, "reject");

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ proposal: { status: "rejected", result: null } });
    expect((await decide(token, id, proposal, "confirm")).status).toBe(409);
    expect(await recipeCount(token)).toBe(0);
  });

  it("tells the model what came of its Proposals", async () => {
    const { token } = await proUser();
    const id = randomUUID();
    const { proposal } = await propose(token, id);
    await decide(token, id, proposal, "confirm");
    api.ai.reset();

    await send(token, id, "Thanks");

    expect(api.ai.streamCalls[0]?.messages.at(-2)?.text).toContain(
      '[Proposed Recipe "Quuxberry bowl": confirmed]',
    );
  });

  it("keeps Proposals to their User", async () => {
    const owner = await proUser();
    const other = await proUser();
    const id = randomUUID();
    const { proposal } = await propose(owner.token, id);

    expect((await decide(other.token, id, proposal, "confirm")).status).toBe(404);
    expect((await decide(other.token, id, proposal, "reject")).status).toBe(404);
    expect(
      (await request(owner.token, `/conversations/${id}/proposals/not-a-uuid/confirm`)).status,
    ).toBe(404);
    expect((await decide(owner.token, randomUUID(), proposal, "confirm")).status).toBe(404);
    expect(await recipeCount(other.token)).toBe(0);
  });

  it("answers the model with the problems of an invalid Recipe and proposes nothing", async () => {
    const { token } = await proUser();
    const id = randomUUID();
    api.ai.replyWith(() => ({
      toolCall: { toolName: "create_recipe", input: proposed({ servings: 0, steps: [] }) },
    }));

    const events = await send(token, id, "A recipe please");

    expect(events.some((e) => e.type === "proposal")).toBe(false);
    expect(JSON.stringify(api.ai.toolResults[0])).toContain("not valid");
    const done = events.at(-1);
    if (done?.type !== "done") throw new Error("not done");
    expect(done.message).toMatchObject({ text: AFTER_TOOL_REPLY, proposals: [] });
  });
});
