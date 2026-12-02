import { type Db, schema } from "@foodie/db";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { generateText, type LanguageModel, Output } from "ai";
import { and, count, eq, gt, min } from "drizzle-orm";
import type { z } from "zod";

// The AI gateway (ADR 0008, ADR 0025): every request to a language model goes through
// `generateObject` here. It checks the User's Quotas, picks the model for the task from server
// config, calls it through the Vercel AI SDK and OpenRouter, and logs tokens and cost of every
// request in `ai_requests`.

/** What the API asks models to do. Each task has its own model and Quotas in server config. */
export const AI_TASKS = ["recipe-translation"] as const;
export type AiTask = (typeof AI_TASKS)[number];

/** OpenRouter model per task, used unless `AI_MODELS` names another. */
export const DEFAULT_MODELS: Readonly<Record<AiTask, string>> = {
  "recipe-translation": "google/gemini-2.5-flash",
};

/** How long a Quota counts requests: a rolling window ending now. */
export const QUOTA_PERIODS = { hour: 3_600_000, day: 86_400_000 } as const;
export type QuotaPeriod = keyof typeof QUOTA_PERIODS;

/** At most `limit` requests of a task per User within the last `period`. */
export type Quota = { limit: number; period: QuotaPeriod };

/**
 * Hidden fair-use Quotas per task, used unless `AI_QUOTAS` names others for the task.
 * A task may have several (e.g. per hour and per day); every one must hold.
 */
export const DEFAULT_QUOTAS: Readonly<Record<AiTask, readonly Quota[]>> = {
  "recipe-translation": [{ limit: 30, period: "day" }],
};

export type AiConfig = {
  /** OpenRouter model id per task. */
  models: Readonly<Record<AiTask, string>>;
  /** Quotas per task; an empty list means none. */
  quotas: Readonly<Record<AiTask, readonly Quota[]>>;
  /** Turns a model id into a model: OpenRouter in production, a mock in tests. */
  languageModel: (modelId: string) => LanguageModel;
  /** The current time; tests move it to see Quotas reset. */
  now?: () => Date;
};

/**
 * Reads the AI config from the environment, or null without OPENROUTER_API_KEY (AI routes then
 * answer 503). `AI_MODELS` overrides models per task, e.g.
 * `recipe-translation=openai/gpt-5-mini`. `AI_QUOTAS` replaces the Quotas of the tasks it
 * names, e.g. `recipe-translation=10/hour,recipe-translation=30/day`. A malformed entry or an
 * unknown task stops the API from starting.
 */
export function readAiConfig(env: Record<string, string | undefined>): AiConfig | null {
  const models = { ...DEFAULT_MODELS };
  for (const [task, model] of taskPairs("AI_MODELS", env.AI_MODELS, "<model>")) {
    models[task] = model;
  }

  const quotas: Record<AiTask, readonly Quota[]> = { ...DEFAULT_QUOTAS };
  const replaced = new Set<AiTask>();
  for (const [task, value] of taskPairs("AI_QUOTAS", env.AI_QUOTAS, "<limit>/<hour|day>")) {
    const [, limit, period] = /^(\d+)\/(\w+)$/.exec(value) ?? [];
    if (limit === undefined || !isQuotaPeriod(period)) {
      throw new Error(`AI_QUOTAS: expected "<task>=<limit>/<hour|day>", got "${task}=${value}"`);
    }
    const quota = { limit: Number(limit), period };
    quotas[task] = replaced.has(task) ? [...quotas[task], quota] : [quota];
    replaced.add(task);
  }

  if (!env.OPENROUTER_API_KEY) return null;

  const openrouter = createOpenRouter({ apiKey: env.OPENROUTER_API_KEY, appName: "Foodie" });
  // `usage.include` makes OpenRouter report what each request cost.
  return { models, quotas, languageModel: (id) => openrouter(id, { usage: { include: true } }) };
}

/** The `task=value` pairs of a comma-separated variable; throws on an unknown task or no value. */
function taskPairs(name: string, raw: string | undefined, shape: string): [AiTask, string][] {
  return (raw ?? "")
    .split(",")
    .filter((pair) => pair.trim())
    .map((pair) => {
      const [task = "", value = ""] = pair.split("=").map((s) => s.trim());
      if (!isAiTask(task) || !value) {
        throw new Error(
          `${name}: expected "<task>=${shape}" with a task among ${AI_TASKS.join(", ")}, got "${pair}"`,
        );
      }
      return [task, value];
    });
}

function isAiTask(name: string): name is AiTask {
  return (AI_TASKS as readonly string[]).includes(name);
}

function isQuotaPeriod(name: string | undefined): name is QuotaPeriod {
  return name !== undefined && Object.hasOwn(QUOTA_PERIODS, name);
}

/** The model failed or answered something that does not fit the schema. */
export class AiFailedError extends Error {}

/** The User reached a Quota of the task, so the model was not called. Routes answer 429. */
export class AiQuotaError extends Error {
  constructor(
    readonly task: AiTask,
    /** Seconds until the oldest counted request leaves the Quota's window. */
    readonly retryAfterSeconds: number,
  ) {
    super(`Quota reached for AI task ${task}`);
  }
}

export type AiObjectRequest<T> = {
  /** The User the request is made for: the cost is logged against them. */
  userId: string;
  task: AiTask;
  /** Zod schema of the answer; the model is asked for structured output matching it. */
  schema: z.ZodType<T>;
  system: string;
  prompt: string;
};

/** What a model call used. */
export type AiUsage = { inputTokens: number; outputTokens: number; costUsd: number };

export type AiGateway = {
  /**
   * Asks the task's model for an object matching `schema`. Throws `AiQuotaError` without
   * calling the model when a Quota is reached, and `AiFailedError` when the model fails.
   */
  generateObject<T>(request: AiObjectRequest<T>): Promise<T>;
  /**
   * Throws `AiQuotaError` when the User may not make another request of the task now.
   * `generateObject` does this itself; a task that calls the model another way (streaming)
   * calls it before the model, then `logRequest` once the model has answered.
   */
  checkLimits(request: { userId: string; task: AiTask }): Promise<void>;
  /** Records a paid model call in `ai_requests`. */
  logRequest(request: { userId: string; task: AiTask; model: string } & AiUsage): Promise<void>;
};

export function createAiGateway(db: Db, config: AiConfig): AiGateway {
  const now = config.now ?? (() => new Date());

  async function checkLimits({ userId, task }: { userId: string; task: AiTask }) {
    const at = now().getTime();
    for (const { limit, period } of config.quotas[task]) {
      const window = QUOTA_PERIODS[period];
      const [used] = await db
        .select({ requests: count(), oldest: min(schema.aiRequests.createdAt) })
        .from(schema.aiRequests)
        .where(
          and(
            eq(schema.aiRequests.userId, userId),
            eq(schema.aiRequests.task, task),
            gt(schema.aiRequests.createdAt, new Date(at - window)),
          ),
        );
      if (used && used.requests >= limit) {
        const freesAt = (used.oldest ? new Date(used.oldest).getTime() : at) + window;
        throw new AiQuotaError(task, Math.max(1, Math.ceil((freesAt - at) / 1000)));
      }
    }
  }

  async function logRequest({
    userId,
    task,
    model,
    inputTokens,
    outputTokens,
    costUsd,
  }: { userId: string; task: AiTask; model: string } & AiUsage) {
    await db
      .insert(schema.aiRequests)
      .values({ userId, task, model, inputTokens, outputTokens, costUsd, createdAt: now() });
  }

  return {
    checkLimits,
    logRequest,
    async generateObject({ userId, task, schema: answerSchema, system, prompt }) {
      // Concurrent requests may each pass the check before any is logged; for fair-use
      // limits a few extra requests are acceptable.
      await checkLimits({ userId, task });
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
          await logRequest({ userId, task, model, inputTokens, outputTokens, costUsd });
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
