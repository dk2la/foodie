import { schema } from "@foodie/db";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { AiFailedError, createAiGateway, DEFAULT_MODELS, readAiConfig } from "./ai.js";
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
});
