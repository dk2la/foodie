import { type Db, schema } from "@foodie/db";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import * as Sentry from "@sentry/node";
import {
  generateText,
  type LanguageModel,
  type ModelMessage,
  Output,
  stepCountIs,
  streamText,
  type ToolSet,
} from "ai";
import { and, count, eq, gt, gte, lt, min, sql } from "drizzle-orm";
import type { z } from "zod";
import { analytics } from "./analytics.js";

// The AI gateway (ADR 0008, ADR 0025, ADR 0029): every request to a language model goes through
// `generateObject` or `streamText` here. It checks the AI Budget and the User's Quotas, picks the model for the task from server
// config, calls it through the Vercel AI SDK and OpenRouter, and logs tokens and cost of every
// request in `ai_requests`.

/** What the API asks models to do. Each task has its own model and Quotas in server config. */
export const AI_TASKS = [
  "nutritionist",
  "recipe-translation",
  "ai-import",
  // AI Import of a video without text: the model listens to its audio (ADR 0059).
  "ai-import-audio",
] as const;
export type AiTask = (typeof AI_TASKS)[number];

/** OpenRouter model per task, used unless `AI_MODELS` names another. */
export const DEFAULT_MODELS: Readonly<Record<AiTask, string>> = {
  nutritionist: "google/gemini-2.5-flash",
  "recipe-translation": "google/gemini-2.5-flash",
  "ai-import": "google/gemini-2.5-flash",
  // Must accept mp3 audio input on OpenRouter.
  "ai-import-audio": "google/gemini-2.5-flash",
};

/** How long a Quota counts requests: a rolling window ending now. */
export const QUOTA_PERIODS = { hour: 3_600_000, day: 86_400_000 } as const;
export type QuotaPeriod = keyof typeof QUOTA_PERIODS;

/** At most `limit` requests of a task per User within the last `period`. */
export type Quota = { limit: number; period: QuotaPeriod };

/**
 * Hidden fair-use Quotas per task, used unless `AI_QUOTAS` names others for the task.
 * A task may have several (e.g. per hour and per day); every one must hold.
 * `docs/ai.md` lists them; keep it in step.
 */
export const DEFAULT_QUOTAS: Readonly<Record<AiTask, readonly Quota[]>> = {
  // Each message to the Nutritionist is one request; about 200 a day (PRD).
  nutritionist: [
    { limit: 30, period: "hour" },
    { limit: 200, period: "day" },
  ],
  "recipe-translation": [{ limit: 30, period: "day" }],
  "ai-import": [{ limit: 30, period: "day" }],
  // Audio costs more than text: up to 15 minutes of it per request.
  "ai-import-audio": [{ limit: 10, period: "day" }],
};

/** The AI Budget in US dollars per UTC calendar month, unless `AI_MONTHLY_BUDGET_USD` sets another. */
export const DEFAULT_MONTHLY_BUDGET_USD = 100;

export type AiConfig = {
  /** OpenRouter model id per task. */
  models: Readonly<Record<AiTask, string>>;
  /** Quotas per task; an empty list means none. */
  quotas: Readonly<Record<AiTask, readonly Quota[]>>;
  /** The AI Budget: once a month's spending reaches it, every AI request is refused. */
  monthlyBudgetUsd: number;
  /** Turns a model id into a model: OpenRouter in production, a mock in tests. */
  languageModel: (modelId: string) => LanguageModel;
  /** The current time; tests move it to see Quotas and the AI Budget reset. */
  now?: () => Date;
  /** Called once when a request takes the month's spending to the AI Budget; tests listen. */
  onBudgetReached?: (spend: { month: string; spentUsd: number; budgetUsd: number }) => void;
};

/**
 * Reads the AI config from the environment, or null without OPENROUTER_API_KEY (AI routes then
 * answer 503). `AI_MODELS` overrides models per task, e.g.
 * `recipe-translation=openai/gpt-5-mini`. `AI_QUOTAS` replaces the Quotas of the tasks it
 * names, e.g. `recipe-translation=10/hour,recipe-translation=30/day`. `AI_MONTHLY_BUDGET_USD`
 * sets the AI Budget. A malformed entry or an unknown task stops the API from starting.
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

  const budget = env.AI_MONTHLY_BUDGET_USD?.trim();
  const monthlyBudgetUsd = budget ? Number(budget) : DEFAULT_MONTHLY_BUDGET_USD;
  if (!Number.isFinite(monthlyBudgetUsd) || monthlyBudgetUsd < 0) {
    throw new Error(`AI_MONTHLY_BUDGET_USD: expected dollars like "100", got "${budget}"`);
  }

  if (!env.OPENROUTER_API_KEY) return null;

  const openrouter = createOpenRouter({ apiKey: env.OPENROUTER_API_KEY, appName: "Foodie" });
  return {
    models,
    quotas,
    monthlyBudgetUsd,
    // `usage.include` makes OpenRouter report what each request cost.
    languageModel: (id) => openrouter(id, { usage: { include: true } }),
  };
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

/** The month's AI spending reached the AI Budget: AI is off for everyone until the next month. */
export class AiBudgetError extends Error {
  constructor() {
    super("The monthly AI Budget is spent");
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
  /** Audio the model hears after the prompt; the task's model must accept audio input. */
  audio?: { data: Uint8Array; mediaType: string };
};

export type AiTextStreamRequest = {
  /** The User the request is made for: the cost is logged against them. */
  userId: string;
  task: AiTask;
  system: string;
  /** The conversation so far, oldest first, ending with the User's new message. */
  messages: ModelMessage[];
  /** Tools the model may call; none by default. */
  tools?: ToolSet;
  /** Model calls in a row, so the model can reply after its tool calls; 1 by default. */
  maxSteps?: number;
  /** Stops the model, e.g. when the app disconnects; what was used is still logged. */
  abortSignal?: AbortSignal;
};

/** What a model call used. */
export type AiUsage = { inputTokens: number; outputTokens: number; costUsd: number };

export type AiGateway = {
  /**
   * Asks the task's model for an object matching `schema`. Throws `AiBudgetError` or
   * `AiQuotaError` without calling the model when the AI Budget is spent or a Quota is
   * reached, and `AiFailedError` when the model fails.
   */
  generateObject<T>(request: AiObjectRequest<T>): Promise<T>;
  /**
   * Starts the task's model on the conversation and resolves to its reply as text deltas.
   * Throws `AiBudgetError` or `AiQuotaError` before calling the model, like `generateObject`.
   * Iterating throws `AiFailedError` when the model fails midway. The request is logged once
   * the reply ends, fails or is abandoned, if the model was reached.
   */
  streamText(request: AiTextStreamRequest): Promise<AsyncIterable<string>>;
  /**
   * Throws `AiBudgetError` or `AiQuotaError` when the User may not make another request of the
   * task now. `generateObject` does this itself; a task that calls the model another way
   * (streaming) calls it before the model, then `logRequest` once the model has answered.
   */
  checkLimits(request: { userId: string; task: AiTask }): Promise<void>;
  /** Records a paid model call in `ai_requests` and in the month's spending. */
  logRequest(request: { userId: string; task: AiTask; model: string } & AiUsage): Promise<void>;
};

export function createAiGateway(db: Db, config: AiConfig): AiGateway {
  const now = config.now ?? (() => new Date());
  const onBudgetReached = config.onBudgetReached ?? alertBudgetReached;

  async function checkLimits({ userId, task }: { userId: string; task: AiTask }) {
    // Concurrent requests may each pass before any is logged, so spending and Quotas can be
    // overshot by the few requests in flight.
    if ((await monthSpend(db, now())) >= config.monthlyBudgetUsd) throw new AiBudgetError();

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
    const at = now();
    const spentUsd = await db.transaction(async (tx) => {
      await tx
        .insert(schema.aiRequests)
        .values({ userId, task, model, inputTokens, outputTokens, costUsd, createdAt: at });
      // The AI Budget counts this table, which keeps no User, so account deletion can't lower it.
      const { aiSpendDays } = schema;
      await tx
        .insert(aiSpendDays)
        .values({ day: at.toISOString().slice(0, 10), task, requests: 1, costUsd })
        .onConflictDoUpdate({
          target: [aiSpendDays.day, aiSpendDays.task],
          set: {
            requests: sql`${aiSpendDays.requests} + 1`,
            costUsd: sql`${aiSpendDays.costUsd} + excluded.cost_usd`,
          },
        });
      return monthSpend(tx, at);
    });
    await analytics.track(userId, "ai_request", {
      task,
      model,
      cost_usd: costUsd,
      input_tokens: inputTokens,
      output_tokens: outputTokens,
    });
    const budgetUsd = config.monthlyBudgetUsd;
    if (spentUsd >= budgetUsd && spentUsd - costUsd < budgetUsd) {
      onBudgetReached({ month: at.toISOString().slice(0, 7), spentUsd, budgetUsd });
    }
  }

  return {
    checkLimits,
    logRequest,
    async streamText({ userId, task, system, messages, tools, maxSteps = 1, abortSignal }) {
      await checkLimits({ userId, task });
      const model = config.models[task];
      const result = streamText({
        model: config.languageModel(model),
        system,
        messages,
        tools,
        stopWhen: stepCountIs(maxSteps),
        abortSignal,
      });
      return (async function* () {
        const used = { inputTokens: 0, outputTokens: 0, costUsd: 0, reached: false };
        // Text of a step after a tool call starts a new paragraph.
        let wroteText = false;
        let newStep = false;
        try {
          for await (const part of result.fullStream) {
            if (part.type === "text-delta") {
              used.reached = true;
              if (newStep && wroteText) yield "\n\n";
              newStep = false;
              wroteText = true;
              yield part.text;
            } else if (part.type === "start-step") {
              newStep = true;
            } else if (part.type === "finish-step") {
              used.reached = true;
              used.inputTokens += part.usage.inputTokens ?? 0;
              used.outputTokens += part.usage.outputTokens ?? 0;
              used.costUsd += openRouterCost(part.providerMetadata);
            } else if (part.type === "error") {
              throw new AiFailedError(`AI task ${task} failed on ${model}`, { cause: part.error });
            }
          }
        } catch (error) {
          if (error instanceof AiFailedError) throw error;
          throw new AiFailedError(`AI task ${task} failed on ${model}`, { cause: error });
        } finally {
          // An abandoned reply was still paid for up to where it stopped; its usage may be unknown.
          if (used.reached) {
            const { inputTokens, outputTokens, costUsd } = used;
            await logRequest({ userId, task, model, inputTokens, outputTokens, costUsd });
          }
        }
      })();
    },
    async generateObject({ userId, task, schema: answerSchema, system, prompt, audio }) {
      await checkLimits({ userId, task });
      const model = config.models[task];
      const used = { inputTokens: 0, outputTokens: 0, costUsd: 0, steps: 0 };
      try {
        const { output } = await generateText({
          model: config.languageModel(model),
          output: Output.object({ schema: answerSchema }),
          system,
          ...(audio
            ? {
                messages: [
                  {
                    role: "user" as const,
                    content: [
                      { type: "text" as const, text: prompt },
                      { type: "file" as const, data: audio.data, mediaType: audio.mediaType },
                    ],
                  },
                ],
              }
            : { prompt }),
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

/** Dollars spent on AI in the UTC calendar month of `at`. */
async function monthSpend(db: Pick<Db, "select">, at: Date): Promise<number> {
  const { aiSpendDays } = schema;
  const start = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1));
  const end = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1));
  const [row] = await db
    .select({ usd: sql<string | null>`sum(${aiSpendDays.costUsd})` })
    .from(aiSpendDays)
    .where(
      and(
        gte(aiSpendDays.day, start.toISOString().slice(0, 10)),
        lt(aiSpendDays.day, end.toISOString().slice(0, 10)),
      ),
    );
  return Number(row?.usd ?? 0);
}

/**
 * The owner's alert when the AI Budget is spent: an error in the Lambda logs (CloudWatch) and in Sentry
 * (which notifies by email). AI stays off until the next month or a higher budget.
 */
function alertBudgetReached(spend: { month: string; spentUsd: number; budgetUsd: number }) {
  const message = `AI Budget reached for ${spend.month}: $${spend.spentUsd.toFixed(2)} of $${spend.budgetUsd}. AI features are off until next month.`;
  console.error(message);
  Sentry.captureMessage(message, { level: "error", tags: { alert: "ai-budget" } });
}

/** The dollar cost OpenRouter reported for a model call, or 0 if it reported none. */
function openRouterCost(metadata: unknown): number {
  const cost = (metadata as { openrouter?: { usage?: { cost?: unknown } } } | undefined)?.openrouter
    ?.usage?.cost;
  return typeof cost === "number" && Number.isFinite(cost) ? cost : 0;
}
