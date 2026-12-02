import { MockLanguageModelV4 } from "ai/test";
import {
  type AiConfig,
  DEFAULT_MODELS,
  DEFAULT_MONTHLY_BUDGET_USD,
  DEFAULT_QUOTAS,
} from "../ai.js";

type CallOptions = Parameters<MockLanguageModelV4["doGenerate"]>[0];

/** What the mock model answers a prompt with: a JSON value, or a raw text. */
export type MockAnswer = (prompt: string) => unknown;

/**
 * The AI gateway's test double: models that never touch the network. By default each answers
 * the prompt's JSON with every string prefixed "[translated] "; `answerWith` changes that.
 * Every call reports 100 input and 50 output tokens costing `COST_PER_CALL` dollars.
 */
export function createMockAi() {
  let answer: MockAnswer = (prompt) => prefixStrings(JSON.parse(prompt));
  let failing = false;
  let clock: Date | null = null;
  const calls: { modelId: string; system: string; prompt: string }[] = [];

  const config: AiConfig = {
    models: DEFAULT_MODELS,
    quotas: DEFAULT_QUOTAS,
    monthlyBudgetUsd: DEFAULT_MONTHLY_BUDGET_USD,
    now: () => clock ?? new Date(),
    languageModel: (modelId) =>
      new MockLanguageModelV4({
        provider: "openrouter",
        modelId,
        doGenerate: async (options) => {
          const { system, prompt } = promptOf(options);
          calls.push({ modelId, system, prompt });
          if (failing) throw new Error("mock model is down");
          const value = answer(prompt);
          return {
            content: [
              { type: "text", text: typeof value === "string" ? value : JSON.stringify(value) },
            ],
            finishReason: { unified: "stop", raw: undefined },
            usage: {
              inputTokens: {
                total: 100,
                noCache: 100,
                cacheRead: undefined,
                cacheWrite: undefined,
              },
              outputTokens: { total: 50, text: 50, reasoning: undefined },
            },
            providerMetadata: { openrouter: { usage: { cost: COST_PER_CALL } } },
            warnings: [],
          };
        },
      }),
  };

  return {
    config,
    calls,
    answerWith(next: MockAnswer) {
      answer = next;
    },
    /** Moves the gateway's clock, e.g. into a month of its own for AI Budget tests. */
    setNow(date: Date | null) {
      clock = date;
    },
    /** Makes every model call throw, as when OpenRouter is down. */
    fail() {
      failing = true;
    },
    reset() {
      answer = (prompt) => prefixStrings(JSON.parse(prompt));
      failing = false;
      clock = null;
      calls.length = 0;
    },
  };
}

export const COST_PER_CALL = 0.0012;

/** The value with every string in it prefixed "[translated] ". */
export function prefixStrings(value: unknown): unknown {
  if (typeof value === "string") return `[translated] ${value}`;
  if (Array.isArray(value)) return value.map(prefixStrings);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, prefixStrings(v)]));
  }
  return value;
}

function promptOf(options: CallOptions) {
  const texts = (role: string) =>
    options.prompt
      .filter((m) => m.role === role)
      .flatMap((m) =>
        typeof m.content === "string"
          ? [m.content]
          : m.content.flatMap((part) => (part.type === "text" ? [part.text] : [])),
      )
      .join("\n");
  return { system: texts("system"), prompt: texts("user") };
}
