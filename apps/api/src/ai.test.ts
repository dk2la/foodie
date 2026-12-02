import { schema } from "@foodie/db";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import {
  AiFailedError,
  AiQuotaError,
  createAiGateway,
  DEFAULT_MODELS,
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
    models: { "recipe-translation": "test/model-a" },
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
      { modelId: "test/model-a", system: "Be brief.", prompt: '{"greeting":"hello"}' },
    ]);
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
      quotas: { "recipe-translation": [{ limit: 2, period: "day" }] },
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
        quotas: { "recipe-translation": [] },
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
});
