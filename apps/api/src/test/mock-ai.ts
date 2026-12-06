import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import {
  type AiConfig,
  DEFAULT_MODELS,
  DEFAULT_MONTHLY_BUDGET_USD,
  DEFAULT_QUOTAS,
} from "../ai.js";

type CallOptions = Parameters<MockLanguageModelV4["doGenerate"]>[0];
type StreamPart =
  Awaited<ReturnType<MockLanguageModelV4["doStream"]>>["stream"] extends ReadableStream<infer P>
    ? P
    : never;

/** What the mock model answers a prompt with: a JSON value, or a raw text. */
export type MockAnswer = (prompt: string) => unknown;

/**
 * What the mock model streams back to a conversation, given the last User message: its reply
 * text, or a tool call (after some text, if given). After the tool's result it replies
 * `AFTER_TOOL_REPLY`.
 */
export type MockReply = (
  lastUserText: string,
) => string | { text?: string; toolCall: { toolName: string; input: unknown } };

/** What the mock model says once a tool it called has answered. */
export const AFTER_TOOL_REPLY = "Here you go.";

/** A message the model saw in a streamed conversation. */
export type MockMessage = { role: string; text: string };

const defaultReply: MockReply = (text) => `You said: ${text}`;

const USAGE = {
  inputTokens: { total: 100, noCache: 100, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 50, text: 50, reasoning: undefined },
};

/**
 * The AI gateway's test double: models that never touch the network. By default each answers
 * the prompt's JSON with every string prefixed "[translated] "; `answerWith` changes that.
 * Streamed replies (the Nutritionist) echo the last User message, word by word; `replyWith`
 * changes that. Every call reports 100 input and 50 output tokens costing `COST_PER_CALL` dollars.
 */
export function createMockAi() {
  let answer: MockAnswer = (prompt) => prefixStrings(JSON.parse(prompt));
  let reply: MockReply = defaultReply;
  let failing = false;
  let failingCalls = 0;
  let failingMidway = false;
  let clock: Date | null = null;
  const calls: { modelId: string; system: string; prompt: string; files: string[] }[] = [];
  const streamCalls: { modelId: string; system: string; messages: MockMessage[] }[] = [];
  const toolResults: unknown[] = [];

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
          const { system, prompt, files } = promptOf(options);
          calls.push({ modelId, system, prompt, files });
          if (failing || failingCalls > 0) {
            failingCalls = Math.max(0, failingCalls - 1);
            throw new Error("mock model is down");
          }
          const value = answer(prompt);
          return {
            content: [
              { type: "text", text: typeof value === "string" ? value : JSON.stringify(value) },
            ],
            finishReason: { unified: "stop", raw: undefined },
            usage: USAGE,
            providerMetadata: { openrouter: { usage: { cost: COST_PER_CALL } } },
            warnings: [],
          };
        },
        doStream: async (options) => {
          const { system } = promptOf(options);
          const messages = messagesOf(options);
          streamCalls.push({ modelId, system, messages });
          if (failing) throw new Error("mock model is down");
          const last = options.prompt.at(-1);
          let answer: ReturnType<MockReply>;
          if (last?.role === "tool") {
            for (const part of last.content) {
              if (part.type === "tool-result") toolResults.push(part.output);
            }
            answer = AFTER_TOOL_REPLY;
          } else {
            answer = reply(messages.filter((m) => m.role === "user").at(-1)?.text ?? "");
          }
          const text = typeof answer === "string" ? answer : (answer.text ?? "");
          const toolCall = typeof answer === "string" ? null : answer.toolCall;
          const words = text.match(/\S+\s*/g) ?? [];
          const chunks: StreamPart[] = [
            { type: "stream-start", warnings: [] },
            { type: "text-start", id: "t" },
            ...words.map((delta) => ({ type: "text-delta" as const, id: "t", delta })),
          ];
          if (failingMidway) {
            chunks.push({ type: "error", error: new Error("mock model broke off") });
          } else {
            chunks.push({ type: "text-end", id: "t" });
            if (toolCall) {
              chunks.push({
                type: "tool-call",
                toolCallId: `call-${streamCalls.length}`,
                toolName: toolCall.toolName,
                input: JSON.stringify(toolCall.input),
              });
            }
            chunks.push({
              type: "finish",
              finishReason: toolCall
                ? { unified: "tool-calls", raw: undefined }
                : { unified: "stop", raw: undefined },
              usage: USAGE,
              providerMetadata: { openrouter: { usage: { cost: COST_PER_CALL } } },
            });
          }
          return { stream: simulateReadableStream({ chunks, chunkDelayInMs: null }) };
        },
      }),
  };

  return {
    config,
    calls,
    /** Conversations the streaming model was given, as it saw them. */
    streamCalls,
    /** What the tools the model called answered it, in order. */
    toolResults,
    answerWith(next: MockAnswer) {
      answer = next;
    },
    replyWith(next: MockReply) {
      reply = next;
    },
    /** Makes streamed replies send a few words and then fail. */
    failMidway() {
      failingMidway = true;
    },
    /** Moves the gateway's clock, e.g. into a month of its own for AI Budget tests. */
    setNow(date: Date | null) {
      clock = date;
    },
    /** Makes every model call throw, as when OpenRouter is down. */
    fail() {
      failing = true;
    },
    /** Makes the next `calls` non-streamed model calls throw, as a passing hiccup does. */
    failNext(calls: number) {
      failingCalls = calls;
    },
    reset() {
      answer = (prompt) => prefixStrings(JSON.parse(prompt));
      reply = defaultReply;
      failing = false;
      failingCalls = 0;
      failingMidway = false;
      clock = null;
      calls.length = 0;
      streamCalls.length = 0;
      toolResults.length = 0;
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
  // Files the User message carries, as their media types (e.g. a video's audio).
  const files = options.prompt
    .filter((m) => m.role === "user")
    .flatMap((m) => m.content.flatMap((part) => (part.type === "file" ? [part.mediaType] : [])));
  return { system: texts("system"), prompt: texts("user"), files };
}

function messagesOf(options: CallOptions): MockMessage[] {
  return options.prompt
    .filter((m) => m.role === "user" || m.role === "assistant")
    .map((m) => ({
      role: m.role,
      text: m.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join(""),
    }));
}
