import { randomUUID } from "node:crypto";
import { schema } from "@foodie/db";
import {
  HEALTH_CONSENT_VERSION,
  type HealthProfileInput,
  type NutritionistEvent,
  type Proposal,
  readNutritionistEvents,
} from "@foodie/shared";
import { eq, sql } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestApi, testDatabaseUrl } from "../test/harness.js";
import type { ProposedRecipe } from "./tools.js";

const api = createTestApi();

const DAY = "2026-12-10";
/** The device's date sent with each message: a Meal Plan may start on it or later. */
const TODAY = "2026-12-08";

describe.skipIf(!testDatabaseUrl)(
  "Proposals: replace a Planned Meal, build a Meal Plan (real Postgres, mock model)",
  () => {
    /** 100 kcal, 10 g protein, 5 g fat, 20 g carbs per 100 g; vegan, no allergens. */
    let plimfruit: string;
    /** Vegan but contains peanuts. */
    let grobnut: string;

    beforeAll(async () => {
      const rows = await api.db
        .insert(schema.products)
        .values([
          {
            name: "Plimfruit",
            source: "test",
            caloriesPer100g: 100,
            proteinPer100g: 10,
            fatPer100g: 5,
            carbsPer100g: 20,
            diet: "vegan",
            allergens: [],
          },
          {
            name: "Grobnut",
            source: "test",
            caloriesPer100g: 600,
            proteinPer100g: 25,
            fatPer100g: 50,
            carbsPer100g: 15,
            diet: "vegan",
            allergens: ["peanuts"],
          },
        ])
        .returning({ id: schema.products.id });
      const [p, g] = rows;
      if (!p || !g) throw new Error("no products");
      plimfruit = p.id;
      grobnut = g.id;
    });

    beforeEach(() => api.ai.reset());

    type Client = ReturnType<typeof api.clientFor>;

    async function proUser(health?: Partial<HealthProfileInput>) {
      const token = await api.signInAsGuest();
      const client = api.clientFor(token);
      const userId = (await (await client.me.$get()).json()).user.id;
      const res = await api.sendRevenueCatEvent({
        id: `evt-replace-${userId}`,
        type: "INITIAL_PURCHASE",
        app_user_id: userId,
        entitlement_ids: ["pro"],
        event_timestamp_ms: Date.now(),
        expiration_at_ms: Date.now() + 30 * 24 * 60 * 60 * 1000,
      });
      expect(res.status).toBe(200);
      if (health) await setHealthProfile(client, health);
      return { token, client };
    }

    async function setHealthProfile(client: Client, health: Partial<HealthProfileInput>) {
      const hp = client["health-profile"];
      expect((await hp.consent.$put({ json: { version: HEALTH_CONSENT_VERSION } })).status).toBe(
        200,
      );
      const input: HealthProfileInput = {
        sex: null,
        age: null,
        heightCm: null,
        weightKg: null,
        activityLevel: null,
        goal: null,
        pace: null,
        bodyFatPercent: null,
        dietType: null,
        allergies: [],
        redFlags: [],
        dislikedProductIds: [],
        ...health,
      };
      expect((await hp.$put({ json: input })).status).toBe(200);
    }

    /** A Personal Recipe of `grams` of one Product for `servings`. */
    async function recipe(
      client: Client,
      title: string,
      grams: number,
      servings: number,
      productId = plimfruit,
    ) {
      const res = await client.recipes.$post({
        json: {
          title,
          servings,
          ingredientGroups: [
            {
              name: null,
              ingredients: [
                { key: "a", name: title, productId, quantity: { amount: grams, unit: "g" } },
              ],
            },
          ],
          steps: [{ text: "Cook it." }],
        },
      });
      if (res.status !== 201) throw new Error(`recipe: ${res.status}`);
      return (await res.json()).id;
    }

    async function mealPlan(client: Client) {
      const res = await client["meal-plan"].$get({ query: { from: DAY, to: DAY } });
      if (res.status !== 200) throw new Error(`meal plan: ${res.status}`);
      return res.json();
    }

    async function plan(client: Client, mealSlotId: string, recipeId: string, servings: number) {
      const id = randomUUID();
      const res = await client["meal-plan"]["planned-meals"].$post({
        json: { id, date: DAY, mealSlotId, recipeId, servings },
      });
      expect(res.status).toBe(201);
      return id;
    }

    /**
     * A Household with lunch (Small bowl: 100 kcal a serving, 1 serving) and dinner (Big bowl:
     * 300 kcal a serving, 2 servings) on DAY, and Medium bowl (200 kcal a serving) not planned.
     */
    async function plannedDay(health?: Partial<HealthProfileInput>) {
      const user = await proUser(health);
      const { mealSlots } = await mealPlan(user.client);
      const lunch = mealSlots.find((s) => s.defaultName === "lunch");
      const dinner = mealSlots.find((s) => s.defaultName === "dinner");
      if (!lunch || !dinner) throw new Error("no slots");
      const small = await recipe(user.client, "Small bowl", 200, 2);
      const big = await recipe(user.client, "Big bowl", 300, 1);
      const medium = await recipe(user.client, "Medium bowl", 400, 2);
      const lunchMeal = await plan(user.client, lunch.id, small, 1);
      await plan(user.client, dinner.id, big, 2);
      return { ...user, lunch, small, medium, lunchMeal };
    }

    function request(token: string, path: string, body?: unknown) {
      return api.app.request(path, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    }

    async function send(token: string, conversationId: string, text: string) {
      const res = await request(token, `/conversations/${conversationId}/messages`, {
        text,
        today: TODAY,
      });
      expect(res.status).toBe(200);
      if (!res.body) throw new Error("no body");
      const events: NutritionistEvent[] = [];
      for await (const event of readNutritionistEvents(res.body)) events.push(event);
      return events;
    }

    /** Has the model call `toolName` with `input`; returns the Proposal made, if any. */
    async function callTool(token: string, id: string, toolName: string, input: unknown) {
      api.ai.replyWith(() => ({ toolCall: { toolName, input } }));
      const events = await send(token, id, "Swap my lunch");
      return events.flatMap((e) => (e.type === "proposal" ? [e.proposal] : []))[0] ?? null;
    }

    async function proposeReplacement(token: string, id: string, input: unknown) {
      const proposal = await callTool(token, id, "replace_planned_meal", input);
      if (!proposal) throw new Error(`no proposal: ${JSON.stringify(api.ai.toolResults)}`);
      return proposal;
    }

    const decide = (token: string, id: string, proposal: Proposal, action: "confirm" | "reject") =>
      request(token, `/conversations/${id}/proposals/${proposal.id}/${action}`);

    /** The Recipe the Planned Meal has now. */
    async function recipeOf(client: Client, plannedMealId: string) {
      const { plannedMeals } = await mealPlan(client);
      return plannedMeals.find((m) => m.id === plannedMealId)?.recipe.id;
    }

    it("shows the Planned Meal before and after with the day's Daily Nutrition computed by code", async () => {
      const { token, client, lunch, small, medium, lunchMeal } = await plannedDay();
      const id = randomUUID();

      const proposal = await proposeReplacement(token, id, {
        plannedMealId: lunchMeal,
        recipeId: medium,
        newRecipe: null,
      });

      expect(proposal).toMatchObject({ kind: "replace_planned_meal", status: "pending" });
      if (proposal.kind !== "replace_planned_meal") throw new Error("unreachable");
      const { content } = proposal;
      expect(content.plannedMeal).toMatchObject({
        date: DAY,
        mealSlot: { id: lunch.id, defaultName: "lunch" },
        servings: 1,
        recipe: { id: small, title: "Small bowl", perServing: { calories: 100 } },
      });
      expect(content.replacement).toMatchObject({
        id: medium,
        title: "Medium bowl",
        isCatalog: false,
        perServing: { calories: 200, protein: 20, fat: 10, carbs: 40 },
      });
      // Before: 100 + 2 × 300 kcal; after: 200 + 2 × 300 kcal.
      expect(content.day.before.total.calories).toBe(700);
      expect(content.day.after).toEqual({
        total: { calories: 800, protein: 80, fat: 40, carbs: 160 },
        uncounted: 0,
      });
      expect(JSON.stringify(api.ai.toolResults[0])).toContain('"calories":800');
      // Nothing changed yet.
      expect(await recipeOf(client, lunchMeal)).toBe(small);
    });

    it("confirming replaces the Planned Meal once; rejecting changes nothing", async () => {
      const { token, client, small, medium, lunchMeal } = await plannedDay();
      const id = randomUUID();
      const input = { plannedMealId: lunchMeal, recipeId: medium, newRecipe: null };

      const rejected = await proposeReplacement(token, id, input);
      expect((await decide(token, id, rejected, "reject")).status).toBe(200);
      expect(await recipeOf(client, lunchMeal)).toBe(small);
      // 100 g for lunch, 600 g for dinner.
      const built = await client["shopping-list"].$put({ json: { from: DAY, to: DAY } });
      if (built.status !== 200) throw new Error(`shopping list: ${built.status}`);
      expect((await built.json()).items.map((i) => i.quantity?.amount)).toEqual([700]);

      const proposal = await proposeReplacement(token, id, input);
      const res = await decide(token, id, proposal, "confirm");
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({
        proposal: { status: "confirmed", result: { plannedMealId: lunchMeal, recipeId: medium } },
      });
      const { plannedMeals } = await mealPlan(client);
      expect(plannedMeals.find((m) => m.id === lunchMeal)).toMatchObject({
        servings: 1,
        recipe: { id: medium },
      });
      // The Shopping List follows: 200 g for lunch now.
      const list = await client["shopping-list"].$get();
      if (list.status !== 200) throw new Error(`shopping list: ${list.status}`);
      expect((await list.json()).shoppingList?.items.map((i) => i.quantity?.amount)).toEqual([800]);
      expect((await decide(token, id, proposal, "confirm")).status).toBe(409);
    });

    it("confirming a new Recipe saves it as a Personal Recipe and plans it", async () => {
      const { token, client, lunchMeal } = await plannedDay();
      const id = randomUUID();
      const newRecipe: ProposedRecipe = {
        title: "Plimfruit salad",
        description: "Fresh.",
        servings: 1,
        prepMinutes: 5,
        cookMinutes: null,
        difficulty: "easy",
        cuisine: null,
        tags: [],
        ingredients: [
          { name: "Plimfruit", amount: 150, unit: "g", note: null, productQuery: "plimfruit" },
        ],
        steps: [{ text: "Slice.", timerSeconds: null }],
      };

      const proposal = await proposeReplacement(token, id, {
        plannedMealId: lunchMeal,
        recipeId: null,
        newRecipe,
      });
      if (proposal.kind !== "replace_planned_meal") throw new Error("unreachable");
      expect(proposal.content.replacement).toMatchObject({ id: null, title: "Plimfruit salad" });
      expect(proposal.content.day.after.total.calories).toBe(750);

      const res = await decide(token, id, proposal, "confirm");
      expect(res.status).toBe(200);
      const { result } = ((await res.json()) as { proposal: Proposal }).proposal;
      const recipeId = result && "plannedMealId" in result ? result.recipeId : null;
      if (!recipeId) throw new Error("no recipe");
      expect(await recipeOf(client, lunchMeal)).toBe(recipeId);
      const saved = await client.recipes[":id"].$get({ param: { id: recipeId } });
      expect(saved.status).toBe(200);
    });

    it("rejects confirming as outdated once the Planned Meal changed or is gone", async () => {
      const { token, client, small, medium, lunchMeal } = await plannedDay();
      const id = randomUUID();
      const input = { plannedMealId: lunchMeal, recipeId: medium, newRecipe: null };

      const resized = await proposeReplacement(token, id, input);
      const change = await client["meal-plan"]["planned-meals"][":id"].$patch({
        param: { id: lunchMeal },
        json: { servings: 3, changedAt: new Date().toISOString() },
      });
      expect(change.status).toBe(200);
      const res = await decide(token, id, resized, "confirm");
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: "outdated" });
      expect(await recipeOf(client, lunchMeal)).toBe(small);

      const removed = await proposeReplacement(token, id, input);
      await client["meal-plan"]["planned-meals"][":id"].$delete({ param: { id: lunchMeal } });
      expect(await (await decide(token, id, removed, "confirm")).json()).toEqual({
        error: "outdated",
      });
      // Still pending: it can only be rejected.
      expect((await decide(token, id, removed, "reject")).status).toBe(200);
    });

    it("refuses a replacement with the user's allergen, by Product facts", async () => {
      const { token, client, lunchMeal } = await plannedDay({ allergies: ["peanuts"] });
      const nutty = await recipe(client, "Grobnut bowl", 50, 1, grobnut);
      const id = randomUUID();

      const proposal = await callTool(token, id, "replace_planned_meal", {
        plannedMealId: lunchMeal,
        recipeId: nutty,
        newRecipe: null,
      });

      expect(proposal).toBeNull();
      expect(JSON.stringify(api.ai.toolResults[0])).toContain("diet or allergies");
    });

    it("refuses a new Recipe with the user's allergen, in create_recipe too", async () => {
      const { token } = await proUser({ allergies: ["peanuts"] });
      const id = randomUUID();

      const proposal = await callTool(token, id, "create_recipe", {
        title: "Grobnut snack",
        description: "Crunchy.",
        servings: 1,
        prepMinutes: 1,
        cookMinutes: null,
        difficulty: "easy",
        cuisine: null,
        tags: [],
        ingredients: [
          { name: "Grobnuts", amount: 30, unit: "g", note: null, productQuery: "grobnut" },
        ],
        steps: [{ text: "Eat.", timerSeconds: null }],
      } satisfies ProposedRecipe);

      expect(proposal).toBeNull();
      expect(JSON.stringify(api.ai.toolResults[0])).toContain("Grobnuts: contains peanuts");
    });

    it("is not offered on a Red Flag, and a pending one can't be confirmed after one is added", async () => {
      const flagged = await plannedDay({ redFlags: ["diabetes"] });
      expect(
        await callTool(flagged.token, randomUUID(), "replace_planned_meal", {
          plannedMealId: flagged.lunchMeal,
          recipeId: flagged.medium,
          newRecipe: null,
        }),
      ).toBeNull();
      expect(await recipeOf(flagged.client, flagged.lunchMeal)).toBe(flagged.small);

      const { token, client, small, medium, lunchMeal } = await plannedDay();
      const id = randomUUID();
      const proposal = await proposeReplacement(token, id, {
        plannedMealId: lunchMeal,
        recipeId: medium,
        newRecipe: null,
      });
      await setHealthProfile(client, { redFlags: ["pregnancy"] });
      expect(await (await decide(token, id, proposal, "confirm")).json()).toEqual({
        error: "outdated",
      });
      expect(await recipeOf(client, lunchMeal)).toBe(small);
    });

    it("checks the Health Profile inside the confirming transaction: a Red Flag added just before blocks it", async () => {
      const { token, client, small, medium, lunchMeal } = await plannedDay({});
      const userId = (await (await client.me.$get()).json()).user.id;
      const id = randomUUID();
      const proposal = await proposeReplacement(token, id, {
        plannedMealId: lunchMeal,
        recipeId: medium,
        newRecipe: null,
      });

      let confirming: Promise<Response> | undefined;
      await api.db.transaction(async (tx) => {
        // The Red Flag is saved while the confirm has started but not yet reached the Proposal:
        // the Proposal's row is held until the Red Flag commits.
        await tx
          .select({ id: schema.proposals.id })
          .from(schema.proposals)
          .where(eq(schema.proposals.id, proposal.id))
          .for("update");
        await tx
          .update(schema.healthProfiles)
          .set({ redFlags: ["pregnancy"] })
          .where(eq(schema.healthProfiles.userId, userId));
        confirming = Promise.resolve(decide(token, id, proposal, "confirm"));
        for (let tries = 0; ; tries++) {
          const [waiting] = await tx.execute<{ n: number }>(
            sql`select count(*)::int as n from pg_stat_activity where pg_backend_pid() = any(pg_blocking_pids(pid))`,
          );
          if (waiting?.n) break;
          if (tries > 400) throw new Error("The confirm never waited for the Proposal");
          await new Promise((resolve) => setTimeout(resolve, 25));
        }
      });
      if (!confirming) throw new Error("not confirmed");
      const res = await confirming;

      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: "outdated" });
      expect(await recipeOf(client, lunchMeal)).toBe(small);
    });

    it("finds Recipes that fit the user's diet and allergies, with ids and Nutrition", async () => {
      const { token, client } = await proUser({ allergies: ["peanuts"] });
      await recipe(client, "Plimfruit porridge", 100, 1);
      await recipe(client, "Grobnut porridge", 100, 1, grobnut);

      await callTool(token, randomUUID(), "find_recipes", { query: "porridge" });

      const found = JSON.stringify(api.ai.toolResults[0]);
      expect(found).toContain('"title":"Plimfruit porridge"');
      expect(found).toContain('"calories":100');
      expect(found).not.toContain("Grobnut");
    });

    describe("build a Meal Plan", () => {
      const NEXT_DAY = "2026-12-11";

      /** A Household with Hearty bowl (800 kcal a serving) and its lunch and dinner Meal Slots. */
      async function planner(health?: Partial<HealthProfileInput>) {
        const user = await proUser(health);
        const { mealSlots } = await mealPlan(user.client);
        const lunch = mealSlots.find((s) => s.defaultName === "lunch");
        const dinner = mealSlots.find((s) => s.defaultName === "dinner");
        if (!lunch || !dinner) throw new Error("no slots");
        const hearty = await recipe(user.client, "Hearty bowl", 800, 1);
        const meal = (date: string, mealSlotId: string, recipeId = hearty) => ({
          date,
          mealSlotId,
          recipeId,
          servings: 1,
        });
        return { ...user, lunch, dinner, hearty, meal };
      }

      async function rangePlan(client: Client) {
        const res = await client["meal-plan"].$get({ query: { from: DAY, to: NEXT_DAY } });
        if (res.status !== 200) throw new Error(`meal plan: ${res.status}`);
        return (await res.json()).plannedMeals;
      }

      it("proposes Planned Meals per day and Meal Slot with Daily Nutrition by code, changing nothing", async () => {
        const { token, client, lunch, dinner, hearty, meal } = await planner();

        const proposal = await callTool(token, randomUUID(), "build_meal_plan", {
          from: DAY,
          to: NEXT_DAY,
          meals: [
            meal(DAY, dinner.id),
            meal(DAY, lunch.id),
            meal(NEXT_DAY, lunch.id),
            meal(NEXT_DAY, dinner.id),
          ],
        });

        if (proposal?.kind !== "build_meal_plan")
          throw new Error(JSON.stringify(api.ai.toolResults));
        const { content } = proposal;
        expect(content).toMatchObject({ from: DAY, to: NEXT_DAY, existingPlannedMeals: 0 });
        expect(content.days.map((d) => d.date)).toEqual([DAY, NEXT_DAY]);
        // Lunch before dinner, in the Household's Meal Slot order.
        expect(content.days[0]?.meals.map((m) => m.mealSlotId)).toEqual([lunch.id, dinner.id]);
        expect(content.days[0]?.meals[0]?.recipe).toMatchObject({
          id: hearty,
          title: "Hearty bowl",
        });
        expect(content.days[0]?.nutrition).toEqual({
          total: { calories: 1600, protein: 160, fat: 80, carbs: 320 },
          uncounted: 0,
        });
        expect(JSON.stringify(api.ai.toolResults[0])).toContain('"calories":1600');
        expect(await rangePlan(client)).toEqual([]);
      });

      it("does not show a plan below the safe limits", async () => {
        const { token, lunch, meal } = await planner();

        const tooLittle = await callTool(token, randomUUID(), "build_meal_plan", {
          from: DAY,
          to: DAY,
          meals: [meal(DAY, lunch.id)],
        });

        expect(tooLittle).toBeNull();
        expect(JSON.stringify(api.ai.toolResults[0])).toContain(
          `${DAY} has 800 kcal, below the safe minimum of 1500 kcal`,
        );
      });

      it("does not show a plan clearly under the Daily Targets, which hold the safe pace", async () => {
        // Daily Targets of 2046 kcal: 1600 kcal is above the safe minimum but clearly under them.
        const { token, lunch, dinner, meal } = await planner({
          sex: "female",
          age: 30,
          heightCm: 165,
          weightKg: 60,
          activityLevel: "moderate",
          goal: "maintain",
        });

        const proposal = await callTool(token, randomUUID(), "build_meal_plan", {
          from: DAY,
          to: DAY,
          meals: [meal(DAY, lunch.id), meal(DAY, dinner.id)],
        });

        expect(proposal).toBeNull();
        expect(JSON.stringify(api.ai.toolResults[0])).toContain("clearly under the Daily Targets");
      });

      it("refuses Recipes with the user's allergens, and is not offered on a Red Flag", async () => {
        const allergic = await planner({ allergies: ["peanuts"] });
        const nutty = await recipe(allergic.client, "Grobnut feast", 300, 1, grobnut);
        expect(
          await callTool(allergic.token, randomUUID(), "build_meal_plan", {
            from: DAY,
            to: DAY,
            meals: [
              allergic.meal(DAY, allergic.lunch.id),
              allergic.meal(DAY, allergic.dinner.id, nutty),
            ],
          }),
        ).toBeNull();
        expect(JSON.stringify(api.ai.toolResults[0])).toContain("diet or allergies");

        const flagged = await planner({ redFlags: ["eating_disorder"] });
        expect(
          await callTool(flagged.token, randomUUID(), "build_meal_plan", {
            from: DAY,
            to: DAY,
            meals: [flagged.meal(DAY, flagged.lunch.id), flagged.meal(DAY, flagged.dinner.id)],
          }),
        ).toBeNull();
        expect(await rangePlan(flagged.client)).toEqual([]);
      });

      it("confirming adds to the Planned Meals there, or replaces them", async () => {
        const { token, client, lunch, dinner, meal } = await planner();
        const kept = await recipe(client, "Kept bowl", 100, 1);
        const keptMeal = await plan(client, lunch.id, kept, 1);
        const input = { from: DAY, to: DAY, meals: [meal(DAY, lunch.id), meal(DAY, dinner.id)] };

        const id = randomUUID();
        const added = await callTool(token, id, "build_meal_plan", input);
        if (added?.kind !== "build_meal_plan") throw new Error("no proposal");
        expect(added.content.existingPlannedMeals).toBe(1);
        const res = await request(
          token,
          `/conversations/${id}/proposals/${added.id}/confirm?mode=add`,
        );
        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({
          proposal: { status: "confirmed", result: { mode: "add" } },
        });
        const afterAdd = await rangePlan(client);
        expect(
          afterAdd.map((m) => [
            m.recipe.title,
            m.mealSlotId === lunch.id ? "lunch" : "dinner",
            m.position,
          ]),
        ).toEqual([
          ["Kept bowl", "lunch", 0],
          ["Hearty bowl", "dinner", 0],
          ["Hearty bowl", "lunch", 1],
        ]);
        expect((await decide(token, id, added, "confirm")).status).toBe(409);

        const replaced = await callTool(token, id, "build_meal_plan", input);
        if (!replaced) throw new Error("no proposal");
        const res2 = await request(
          token,
          `/conversations/${id}/proposals/${replaced.id}/confirm?mode=replace`,
        );
        expect(res2.status).toBe(200);
        const afterReplace = await rangePlan(client);
        expect(afterReplace.map((m) => m.recipe.title)).toEqual(["Hearty bowl", "Hearty bowl"]);
        expect(afterReplace.some((m) => m.id === keptMeal)).toBe(false);
      });
    });
  },
);
