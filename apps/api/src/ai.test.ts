import { schema } from "@foodie/db";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import {
  AiBudgetError,
  type AiConfig,
  AiFailedError,
  AiQuotaError,
  createAiGateway,
  DEFAULT_MODELS,
  DEFAULT_MONTHLY_BUDGET_USD,
  DEFAULT_QUOTAS,
  readAiConfig,
} from "./ai.js";
import { createTestApi, testDatabaseUrl } from "./test/harness.js";
import { COST_PER_CALL, createMockAi } from "./test/mock-ai.js";

describe("readAiConfig", () => {
  it("is null without OPENROUTER_API_KEY", () => {
    expect(readAiConfig({})).toBeNull();
  });

  it("uses the default model per task", () => {
    expect(readAiConfig({ OPENROUTER_API_KEY: "k" })?.models).toEqual(DEFAULT_MODELS);
  });

  it("takes a model per task from AI_MODELS", () => {
    const config = readAiConfig({
      OPENROUTER_API_KEY: "k",
      AI_MODELS: " recipe-translation = openai/gpt-5-mini ,",
    });
    expect(config?.models["recipe-translation"]).toBe("openai/gpt-5-mini");
  });

  it("refuses an unknown task or a missing model, so a typo can't go unnoticed", () => {
    expect(() => readAiConfig({ AI_MODELS: "recipe-translate=x/y" })).toThrow(/AI_MODELS/);
    expect(() => readAiConfig({ AI_MODELS: "recipe-translation=" })).toThrow(/AI_MODELS/);
  });

  it("uses the default Quotas per task", () => {
    expect(readAiConfig({ OPENROUTER_API_KEY: "k" })?.quotas).toEqual(DEFAULT_QUOTAS);
  });

  it("gives the Nutritionist about 200 messages a day and 30 an hour (PRD)", () => {
    expect(readAiConfig({ OPENROUTER_API_KEY: "k" })?.quotas.nutritionist).toEqual([
      { limit: 30, period: "hour" },
      { limit: 200, period: "day" },
    ]);
  });

  it("replaces a task's Quotas with those in AI_QUOTAS", () => {
    const config = readAiConfig({
      OPENROUTER_API_KEY: "k",
      AI_QUOTAS: "recipe-translation=10/hour, recipe-translation = 40/day",
    });
    expect(config?.quotas["recipe-translation"]).toEqual([
      { limit: 10, period: "hour" },
      { limit: 40, period: "day" },
    ]);
  });

  it("refuses a malformed Quota", () => {
    for (const AI_QUOTAS of [
      "recipe-translation=10",
      "recipe-translation=10/week",
      "recipe-translation=-1/day",
      "recipe-translate=10/day",
    ]) {
      expect(() => readAiConfig({ AI_QUOTAS }), AI_QUOTAS).toThrow(/AI_QUOTAS/);
    }
  });

  it("takes the AI Budget from AI_MONTHLY_BUDGET_USD, or the default", () => {
    expect(readAiConfig({ OPENROUTER_API_KEY: "k" })?.monthlyBudgetUsd).toBe(
      DEFAULT_MONTHLY_BUDGET_USD,
    );
    const config = readAiConfig({ OPENROUTER_API_KEY: "k", AI_MONTHLY_BUDGET_USD: " 250.5 " });
    expect(config?.monthlyBudgetUsd).toBe(250.5);
  });

  it("refuses a malformed AI Budget", () => {
    expect(() => readAiConfig({ AI_MONTHLY_BUDGET_USD: "$100" })).toThrow(/AI_MONTHLY_BUDGET/);
    expect(() => readAiConfig({ AI_MONTHLY_BUDGET_USD: "-1" })).toThrow(/AI_MONTHLY_BUDGET/);
  });

  it("builds OpenRouter models without calling the network", () => {
    const model = readAiConfig({ OPENROUTER_API_KEY: "k" })?.languageModel("x/y");
    expect(model).toMatchObject({ modelId: "x/y" });
  });
});

const api = createTestApi();

describe.skipIf(!testDatabaseUrl)("AI gateway (real Postgres, mock model)", () => {
  const mock = createMockAi();
  const gateway = createAiGateway(api.db, {
    ...mock.config,
    models: { ...DEFAULT_MODELS, "recipe-translation": "test/model-a" },
  });
  const answerSchema = z.object({ greeting: z.string() });
  let userId: string;

  beforeEach(async () => {
    mock.reset();
    const token = await api.signInAsGuest();
    userId = (await (await api.clientFor(token).me.$get()).json()).user.id;
  });

  async function loggedRequests() {
    return api.db.select().from(schema.aiRequests).where(eq(schema.aiRequests.userId, userId));
  }

  function ask() {
    return gateway.generateObject({
      userId,
      task: "recipe-translation",
      schema: answerSchema,
      system: "Be brief.",
      prompt: '{"greeting":"hello"}',
    });
  }

  it("answers with an object matching the schema from the task's model", async () => {
    expect(await ask()).toEqual({ greeting: "[translated] hello" });
    expect(mock.calls).toEqual([
      { modelId: "test/model-a", system: "Be brief.", prompt: '{"greeting":"hello"}', files: [] },
    ]);
  });

  it("sends audio after the prompt as a file the model hears", async () => {
    const answer = await gateway.generateObject({
      userId,
      task: "recipe-translation",
      schema: answerSchema,
      system: "Be brief.",
      prompt: '{"greeting":"hello"}',
      audio: { data: new Uint8Array([0xff, 0xf3]), mediaType: "audio/mpeg" },
    });

    expect(answer).toEqual({ greeting: "[translated] hello" });
    expect(mock.calls).toMatchObject([{ prompt: '{"greeting":"hello"}', files: ["audio/mpeg"] }]);
    expect(await loggedRequests()).toHaveLength(1);
  });

  it("logs the User, task, model, tokens and cost of the request", async () => {
    await ask();

    const rows = await loggedRequests();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      userId,
      task: "recipe-translation",
      model: "test/model-a",
      inputTokens: 100,
      outputTokens: 50,
      costUsd: COST_PER_CALL,
    });
  });

  it("logs a paid answer that does not fit the schema, then fails", async () => {
    mock.answerWith(() => ({ hello: 1 }));

    await expect(ask()).rejects.toBeInstanceOf(AiFailedError);
    expect(await loggedRequests()).toHaveLength(1);
  });

  it("fails without logging when the model could not be reached", async () => {
    mock.fail();

    await expect(ask()).rejects.toBeInstanceOf(AiFailedError);
    expect(await loggedRequests()).toHaveLength(0);
  });

  describe("Quotas", () => {
    const HOUR = 3_600_000;
    let now: Date;
    const limited = createAiGateway(api.db, {
      ...mock.config,
      quotas: { ...DEFAULT_QUOTAS, "recipe-translation": [{ limit: 2, period: "day" }] },
      now: () => now,
    });

    function askLimited() {
      return limited.generateObject({
        userId,
        task: "recipe-translation",
        schema: answerSchema,
        system: "",
        prompt: '{"greeting":"hi"}',
      });
    }

    beforeEach(() => {
      now = new Date("2026-03-10T12:00:00Z");
    });

    it("refuses a request over the Quota without calling the model", async () => {
      await askLimited();
      now = new Date(now.getTime() + HOUR);
      await askLimited();
      mock.reset();

      const refused = await askLimited().catch((error: unknown) => error);

      expect(refused).toBeInstanceOf(AiQuotaError);
      // The first request leaves the 24-hour window 23 hours from now.
      expect(refused).toMatchObject({ task: "recipe-translation", retryAfterSeconds: 23 * 3600 });
      expect(mock.calls).toEqual([]);
      expect(await loggedRequests()).toHaveLength(2);
    });

    it("allows requests again once the oldest leaves the window", async () => {
      await askLimited();
      now = new Date(now.getTime() + HOUR);
      await askLimited();

      now = new Date(now.getTime() + 23 * HOUR - 1000);
      await expect(askLimited()).rejects.toBeInstanceOf(AiQuotaError);
      now = new Date(now.getTime() + 1000);
      await expect(askLimited()).resolves.toEqual({ greeting: "[translated] hi" });
    });

    it("counts each User and task separately", async () => {
      await askLimited();
      await askLimited();
      const other = await api.signInAsGuest();
      const otherId = (await (await api.clientFor(other).me.$get()).json()).user.id;

      await expect(
        limited.generateObject({
          userId: otherId,
          task: "recipe-translation",
          schema: answerSchema,
          system: "",
          prompt: '{"greeting":"hi"}',
        }),
      ).resolves.toBeDefined();
    });

    it("lets a task without Quotas through", async () => {
      const unlimited = createAiGateway(api.db, {
        ...mock.config,
        quotas: { ...DEFAULT_QUOTAS, "recipe-translation": [] },
        now: () => now,
      });
      for (let i = 0; i < 3; i++) {
        await unlimited.generateObject({
          userId,
          task: "recipe-translation",
          schema: answerSchema,
          system: "",
          prompt: '{"greeting":"hi"}',
        });
      }
      expect(await loggedRequests()).toHaveLength(3);
    });
  });

  describe("AI Budget", () => {
    // Each test spends in a month of its own, far from the months other tests spend in.
    const BUDGET = 2 * COST_PER_CALL;
    let now: Date;
    let alerts: Parameters<NonNullable<AiConfig["onBudgetReached"]>>[0][];
    const budgeted = createAiGateway(api.db, {
      ...mock.config,
      quotas: { ...DEFAULT_QUOTAS, "recipe-translation": [] },
      monthlyBudgetUsd: BUDGET,
      now: () => now,
      onBudgetReached: (spend) => alerts.push(spend),
    });

    beforeEach(() => {
      alerts = [];
    });

    function askBudgeted(forUser = userId) {
      return budgeted.generateObject({
        userId: forUser,
        task: "recipe-translation",
        schema: answerSchema,
        system: "",
        prompt: '{"greeting":"hi"}',
      });
    }

    async function newUser() {
      const token = await api.signInAsGuest();
      const id = (await (await api.clientFor(token).me.$get()).json()).user.id;
      return { token, id };
    }

    it("refuses every User once the month's spending reaches it, without calling the model", async () => {
      now = new Date("2031-01-15T10:00:00Z");
      await askBudgeted();
      await askBudgeted();
      mock.reset();

      await expect(askBudgeted()).rejects.toBeInstanceOf(AiBudgetError);
      await expect(askBudgeted((await newUser()).id)).rejects.toBeInstanceOf(AiBudgetError);
      expect(mock.calls).toEqual([]);
    });

    it("resets in a new month", async () => {
      now = new Date("2031-02-28T23:59:59Z");
      await askBudgeted();
      await askBudgeted();
      await expect(askBudgeted()).rejects.toBeInstanceOf(AiBudgetError);

      now = new Date("2031-03-01T00:00:00Z");
      await expect(askBudgeted()).resolves.toEqual({ greeting: "[translated] hi" });
    });

    it("alerts once, when a request takes the spending to the budget", async () => {
      now = new Date("2031-04-10T08:00:00Z");
      await askBudgeted();
      expect(alerts).toEqual([]);

      await askBudgeted();
      await askBudgeted().catch(() => {});

      expect(alerts).toEqual([{ month: "2031-04", spentUsd: BUDGET, budgetUsd: BUDGET }]);
    });

    it("keeps the month's spending when the account that spent it is deleted", async () => {
      now = new Date("2031-05-20T12:00:00Z");
      const spender = await newUser();
      await askBudgeted(spender.id);
      await askBudgeted(spender.id);

      const deleted = await api.clientFor(spender.token).me.$delete();
      expect(deleted.status).toBe(200);

      const rows = await api.db
        .select()
        .from(schema.aiSpendDays)
        .where(eq(schema.aiSpendDays.day, "2031-05-20"));
      expect(rows).toEqual([
        { day: "2031-05-20", task: "recipe-translation", requests: 2, costUsd: BUDGET },
      ]);
      await expect(askBudgeted()).rejects.toBeInstanceOf(AiBudgetError);
    });
  });
});
