import { type Db, schema } from "@foodie/db";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { generateText, type LanguageModel, Output } from "ai";
import type { z } from "zod";

// The AI gateway (ADR 0008, ADR 0024): every request to a language model goes through
// `generateObject` here. It picks the model for the task from server config, calls it through
// the Vercel AI SDK and OpenRouter, and logs tokens and cost of every request in `ai_requests`.

/** What the API asks models to do. Each task has its own model in server config. */
export const AI_TASKS = ["recipe-translation"] as const;
export type AiTask = (typeof AI_TASKS)[number];

/** OpenRouter model per task, used unless `AI_MODELS` names another. */
export const DEFAULT_MODELS: Readonly<Record<AiTask, string>> = {
  "recipe-translation": "google/gemini-2.5-flash",
};

export type AiConfig = {
  /** OpenRouter model id per task. */
  models: Readonly<Record<AiTask, string>>;
  /** Turns a model id into a model: OpenRouter in production, a mock in tests. */
  languageModel: (modelId: string) => LanguageModel;
};

/**
 * Reads the AI config from the environment, or null without OPENROUTER_API_KEY (AI routes then
 * answer 503). `AI_MODELS` overrides models per task, e.g.
 * `recipe-translation=openai/gpt-5-mini`; an unknown task stops the API from starting.
 */
export function readAiConfig(env: Record<string, string | undefined>): AiConfig | null {
  const models = { ...DEFAULT_MODELS };
  for (const pair of (env.AI_MODELS ?? "").split(",")) {
    if (!pair.trim()) continue;
    const [task = "", model = ""] = pair.split("=").map((s) => s.trim());
    if (!isAiTask(task) || !model) {
      throw new Error(
        `AI_MODELS: expected "<task>=<model>" with a task among ${AI_TASKS.join(", ")}, got "${pair}"`,
      );
    }
    models[task] = model;
  }
  if (!env.OPENROUTER_API_KEY) return null;

  const openrouter = createOpenRouter({ apiKey: env.OPENROUTER_API_KEY, appName: "Foodie" });
  // `usage.include` makes OpenRouter report what each request cost.
  return { models, languageModel: (id) => openrouter(id, { usage: { include: true } }) };
}

function isAiTask(name: string): name is AiTask {
  return (AI_TASKS as readonly string[]).includes(name);
}

/** The model failed or answered something that does not fit the schema. */
export class AiFailedError extends Error {}

export type AiObjectRequest<T> = {
  /** The User the request is made for: the cost is logged against them. */
  userId: string;
  task: AiTask;
  /** Zod schema of the answer; the model is asked for structured output matching it. */
  schema: z.ZodType<T>;
  system: string;
  prompt: string;
};

export type AiGateway = {
  /** Asks the task's model for an object matching `schema`; throws `AiFailedError` if it can't. */
  generateObject<T>(request: AiObjectRequest<T>): Promise<T>;
};

export function createAiGateway(db: Db, config: AiConfig): AiGateway {
  return {
    async generateObject({ userId, task, schema: answerSchema, system, prompt }) {
      // Quotas (#58) and the AI Budget (#59) are checked here, against `ai_requests`,
      // before the model is called.
      const model = config.models[task];
      const used = { inputTokens: 0, outputTokens: 0, costUsd: 0, steps: 0 };
      try {
        const { output } = await generateText({
          model: config.languageModel(model),
          output: Output.object({ schema: answerSchema }),
          system,
          prompt,
          // Each step is a paid model call: count it even when the answer is then rejected.
          onStepEnd: (step) => {
            used.steps += 1;
            used.inputTokens += step.usage.inputTokens ?? 0;
            used.outputTokens += step.usage.outputTokens ?? 0;
            used.costUsd += openRouterCost(step.providerMetadata);
          },
        });
        return output;
      } catch (error) {
        throw new AiFailedError(`AI task ${task} failed on ${model}`, { cause: error });
      } finally {
        if (used.steps > 0) {
          const { inputTokens, outputTokens, costUsd } = used;
          await db
            .insert(schema.aiRequests)
            .values({ userId, task, model, inputTokens, outputTokens, costUsd });
        }
      }
    },
  };
}

/** The dollar cost OpenRouter reported for a model call, or 0 if it reported none. */
function openRouterCost(metadata: unknown): number {
  const cost = (metadata as { openrouter?: { usage?: { cost?: unknown } } } | undefined)?.openrouter
    ?.usage?.cost;
  return typeof cost === "number" && Number.isFinite(cost) ? cost : 0;
}
