import { importProducts, readProductSeed, schema, searchProducts } from "@foodie/db";
import type { Language, Recipe, RecipeInput } from "@foodie/shared";
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AiFailedError, type AiGateway, type AiObjectRequest, DEFAULT_QUOTAS } from "./ai.js";
import { translateRecipe } from "./recipe-translation.js";
import { createTestApi, testDatabaseUrl } from "./test/harness.js";
import { COST_PER_CALL, prefixStrings } from "./test/mock-ai.js";

const recipe: Recipe = {
  id: "8a4b1c0e-0000-4000-8000-000000000001",
  title: "Fried onions",
  description: "Sweet and golden.",
  servings: 2,
  prepMinutes: 5,
  cookMinutes: 15,
  totalMinutes: null,
  difficulty: "easy",
  cuisine: null,
  tags: ["quick"],
  source: { url: "https://example.com/onions", author: "Ann" },
  ingredientGroups: [
    {
      id: "g1",
      name: null,
      ingredients: [
        {
          id: "i-onion",
          name: "Yellow onion",
          productId: "8a4b1c0e-0000-4000-8000-0000000000aa",
          product: null,
          quantity: { amount: 2, unit: "pcs" },
          note: "thinly sliced",
        },
        { id: "i-salt", name: "Salt", productId: null, product: null, quantity: null, note: null },
      ],
    },
    {
      id: "g2",
      name: "To serve",
      ingredients: [
        {
          id: "i-bread",
          name: "Sourdough",
          productId: null,
          product: null,
          quantity: { amount: 150, unit: "g" },
          note: null,
        },
      ],
    },
  ],
  steps: [
    { id: "s1", text: "Fry the onion for 15 min.", timerSeconds: 900, ingredientIds: ["i-onion"] },
    {
      id: "s2",
      text: "Season and serve.",
      timerSeconds: null,
      ingredientIds: ["i-salt", "i-bread"],
    },
  ],
  photo: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

/** A gateway whose model answers with `answer(prompt JSON)`; records the requests. */
function fakeAi(answer: (texts: unknown) => unknown = prefixStrings) {
  const requests: AiObjectRequest<unknown>[] = [];
  const ai: AiGateway = {
    async generateObject<T>(request: AiObjectRequest<T>) {
      requests.push(request as AiObjectRequest<unknown>);
      return request.schema.parse(answer(JSON.parse(request.prompt)));
    },
    streamText: async () => {
      throw new Error("not used");
    },
    checkLimits: async () => {},
    logRequest: async () => {},
  };
  return { ai, requests };
}

describe("translateRecipe", () => {
  it("asks the recipe-translation task for the target language with only the words", async () => {
    const { ai, requests } = fakeAi();

    await translateRecipe(ai, "user-1", recipe, "ru");

    expect(requests).toHaveLength(1);
    const [request] = requests;
    expect(request).toMatchObject({ userId: "user-1", task: "recipe-translation" });
    expect(request?.system).toContain("Russian");
    // Quantities, units, Products and timers never reach the model.
    expect(request?.prompt).not.toMatch(/pcs|productId|quantity|900|timer/);
  });

  it("translates the words and keeps quantities, units, Products, timers and links", async () => {
    const { ai } = fakeAi();

    const input = await translateRecipe(ai, "user-1", recipe, "ru");

    expect(input).toMatchObject({
      title: "[translated] Fried onions",
      description: "[translated] Sweet and golden.",
      servings: 2,
      prepMinutes: 5,
      cookMinutes: 15,
      difficulty: "easy",
      cuisine: null,
      tags: ["[translated] quick"],
      source: { url: "https://example.com/onions", author: "Ann" },
    });
    expect(input.ingredientGroups).toEqual([
      {
        name: null,
        ingredients: [
          {
            key: "i-onion",
            name: "[translated] Yellow onion",
            productId: "8a4b1c0e-0000-4000-8000-0000000000aa",
            quantity: { amount: 2, unit: "pcs" },
            note: "[translated] thinly sliced",
          },
          { key: "i-salt", name: "[translated] Salt", productId: null, quantity: null, note: null },
        ],
      },
      {
        name: "[translated] To serve",
        ingredients: [
          {
            key: "i-bread",
            name: "[translated] Sourdough",
            productId: null,
            quantity: { amount: 150, unit: "g" },
            note: null,
          },
        ],
      },
    ]);
    expect(input.steps).toEqual([
      {
        text: "[translated] Fry the onion for 15 min.",
        timerSeconds: 900,
        ingredientKeys: ["i-onion"],
      },
      {
        text: "[translated] Season and serve.",
        timerSeconds: null,
        ingredientKeys: ["i-salt", "i-bread"],
      },
    ]);
  });

  it("keeps an empty note or group name empty even if the model fills it in", async () => {
    const { ai } = fakeAi((texts) => {
      const t = prefixStrings(texts) as {
        ingredientGroups: { name: string | null; ingredients: { note: string | null }[] }[];
      };
      for (const g of t.ingredientGroups) {
        g.name = "invented";
        for (const i of g.ingredients) i.note = "invented";
      }
      return t;
    });

    const input = await translateRecipe(ai, "user-1", recipe, "de");

    expect(input.ingredientGroups[0]?.name).toBeNull();
    expect(input.ingredientGroups[0]?.ingredients[1]?.note).toBeNull();
  });

  it("fails when the translation drops a Step", async () => {
    const { ai } = fakeAi((texts) => {
      const t = prefixStrings(texts) as { steps: unknown[] };
      return { ...t, steps: t.steps.slice(1) };
    });

    await expect(translateRecipe(ai, "user-1", recipe, "fr")).rejects.toBeInstanceOf(AiFailedError);
  });

  it("fails when the translation moves an Ingredient to another group", async () => {
    const { ai } = fakeAi((texts) => {
      const t = prefixStrings(texts) as { ingredientGroups: { ingredients: unknown[] }[] };
      const [first, second] = t.ingredientGroups;
      second?.ingredients.push(first?.ingredients.pop());
      return t;
    });

    await expect(translateRecipe(ai, "user-1", recipe, "fr")).rejects.toBeInstanceOf(AiFailedError);
  });

  it("fails when the translated title is empty", async () => {
    const { ai } = fakeAi((texts) => ({ ...(prefixStrings(texts) as object), title: " " }));

    await expect(translateRecipe(ai, "user-1", recipe, "fr")).rejects.toBeInstanceOf(AiFailedError);
  });
});

const api = createTestApi();
type Client = ReturnType<typeof api.clientFor>;

describe.skipIf(!testDatabaseUrl)(
  "POST /recipes/:id/translation (real Postgres, mock model)",
  () => {
    let onionId: string;

    beforeAll(async () => {
      await importProducts(api.db, await readProductSeed());
      const [onion] = await searchProducts(api.db, "onion", { limit: 1 });
      if (!onion) throw new Error("the seed has no onion");
      onionId = onion.id;
    }, 120_000);

    beforeEach(() => api.ai.reset());

    async function guest({ pro }: { pro: boolean }) {
      const token = await api.signInAsGuest();
      const userId = (await (await api.clientFor(token).me.$get()).json()).user.id;
      if (pro) {
        const res = await api.sendRevenueCatEvent({
          id: `evt-translation-${userId}`,
          type: "INITIAL_PURCHASE",
          app_user_id: userId,
          entitlement_ids: ["pro"],
          event_timestamp_ms: Date.now(),
          expiration_at_ms: Date.now() + 30 * 24 * 60 * 60 * 1000,
        });
        expect(res.status).toBe(200);
      }
      return { client: api.clientFor(token), userId };
    }

    async function savedRecipe(client: Client) {
      const input: RecipeInput = {
        title: "Fried onions",
        servings: 2,
        ingredientGroups: [
          {
            ingredients: [
              {
                key: "onion",
                name: "Yellow onion",
                productId: onionId,
                quantity: { amount: 2, unit: "pcs" },
                note: "sliced",
              },
            ],
          },
        ],
        steps: [{ text: "Fry slowly.", timerSeconds: 900, ingredientKeys: ["onion"] }],
      };
      const res = await client.recipes.$post({ json: input });
      if (res.status !== 201) throw new Error(`Creating the recipe failed: ${res.status}`);
      return res.json();
    }

    function translate(client: Client, id: string, language = "ru") {
      return client.recipes[":id"].translation.$post({
        param: { id },
        json: { language: language as Language },
      });
    }

    it("saves the translation as a new Personal Recipe with the same quantities and Products", async () => {
      const { client, userId } = await guest({ pro: true });
      const original = await savedRecipe(client);

      const res = await translate(client, original.id);

      expect(res.status).toBe(201);
      if (res.status !== 201) throw new Error("unreachable");
      const translated = await res.json();
      expect(translated.id).not.toBe(original.id);
      expect(translated.title).toBe("[translated] Fried onions");
      const [ingredient] = translated.ingredientGroups[0]?.ingredients ?? [];
      expect(ingredient).toMatchObject({
        name: "[translated] Yellow onion",
        productId: onionId,
        quantity: { amount: 2, unit: "pcs" },
        note: "[translated] sliced",
      });
      expect(translated.steps).toEqual([
        {
          id: expect.any(String),
          text: "[translated] Fry slowly.",
          timerSeconds: 900,
          ingredientIds: [ingredient?.id],
        },
      ]);

      // The original stays as it was.
      const read = await client.recipes[":id"].$get({ param: { id: original.id } });
      expect(await read.json()).toEqual(original);

      // The request is in the cost log.
      const log = await api.db
        .select()
        .from(schema.aiRequests)
        .where(eq(schema.aiRequests.userId, userId));
      expect(log).toMatchObject([{ task: "recipe-translation", costUsd: COST_PER_CALL }]);
    });

    it("answers 403 pro_required without Pro and never calls the model", async () => {
      const { client } = await guest({ pro: false });
      const recipe = await savedRecipe(client);

      const res = await translate(client, recipe.id);

      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: "pro_required", feature: "recipe-translation" });
      expect(api.ai.calls).toEqual([]);
    });

    it("answers 404 for another Household's Recipe", async () => {
      const { client: owner } = await guest({ pro: false });
      const { client: stranger } = await guest({ pro: true });
      const recipe = await savedRecipe(owner);

      expect((await translate(stranger, recipe.id)).status).toBe(404);
      expect((await translate(stranger, "not-a-uuid")).status).toBe(404);
      expect(api.ai.calls).toEqual([]);
    });

    it("answers 400 for a language the app does not support", async () => {
      const { client } = await guest({ pro: true });
      const recipe = await savedRecipe(client);

      expect((await translate(client, recipe.id, "xx")).status).toBe(400);
    });

    it("answers 502 and saves nothing when the model fails", async () => {
      const { client } = await guest({ pro: true });
      const recipe = await savedRecipe(client);
      api.ai.fail();

      const res = await translate(client, recipe.id);

      expect(res.status).toBe(502);
      expect(await res.json()).toEqual({ error: "translation failed" });
      expect((await (await client.recipes.$get()).json()).recipes).toHaveLength(1);
    });

    it("answers 429 quota_exceeded once the User reached the Quota, without calling the model", async () => {
      const { client, userId } = await guest({ pro: true });
      const recipe = await savedRecipe(client);
      const [quota] = DEFAULT_QUOTAS["recipe-translation"];
      if (!quota) throw new Error("recipe-translation has no Quota");
      await api.db.insert(schema.aiRequests).values(
        Array.from({ length: quota.limit }, () => ({
          userId,
          task: "recipe-translation",
          model: "test/model",
          inputTokens: 1,
          outputTokens: 1,
          costUsd: 0,
        })),
      );

      const res = await translate(client, recipe.id);

      expect(res.status).toBe(429);
      expect(await res.json()).toEqual({
        error: "quota_exceeded",
        retryAfterSeconds: expect.any(Number),
      });
      expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
      expect(api.ai.calls).toEqual([]);
    });

    it("answers 503 ai_unavailable once the month's AI Budget is spent, without calling the model", async () => {
      const { client } = await guest({ pro: true });
      const recipe = await savedRecipe(client);
      // A month of its own, so other tests keep their budget.
      api.ai.setNow(new Date("2032-07-15T12:00:00Z"));
      await api.db.insert(schema.aiSpendDays).values({
        day: "2032-07-01",
        task: "recipe-translation",
        requests: 1,
        costUsd: api.ai.config.monthlyBudgetUsd,
      });

      const res = await translate(client, recipe.id);

      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ error: "ai_unavailable" });
      expect(api.ai.calls).toEqual([]);
    });
  },
);
