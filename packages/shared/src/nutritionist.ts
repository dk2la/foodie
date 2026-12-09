import { z } from "zod";
import { isIsoDate } from "./meal-plan.js";
import type { Proposal } from "./proposal.js";
import type { SafetyNote } from "./reply-safety.js";

// Conversations with the Nutritionist (GLOSSARY): what the API and the app exchange.
// A reply streams as NDJSON: one `NutritionistEvent` per line.

export const CONVERSATION_LIMITS = {
  /** Characters in one message the User sends. */
  message: 4000,
  /** Characters in a Conversation's title. */
  title: 80,
} as const;

/**
 * What the User sends to the Nutritionist. `today` is the device's calendar date (YYYY-MM-DD),
 * so the Meal Plan in the Nutritionist's context starts on the User's day; UTC when left out.
 */
export const nutritionistMessageInput = z.object({
  text: z.string().trim().min(1).max(CONVERSATION_LIMITS.message),
  today: z.string().refine(isIsoDate, "must be a date as YYYY-MM-DD").optional(),
});

/** A Conversation's new title. */
export const conversationTitleInput = z.object({
  title: z.string().trim().min(1).max(CONVERSATION_LIMITS.title),
});

/** A Conversation in the list. */
export type ConversationSummary = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
};

/** One message of a Conversation: the User's or the Nutritionist's. */
export type ConversationMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  /** The Proposals the Nutritionist made in this message; always empty for the User's. */
  proposals: Proposal[];
  /** Set when the Nutritionist's text gives a figure outside the safe limits; null otherwise. */
  safetyNote: SafetyNote | null;
  createdAt: string;
};

export type Conversation = ConversationSummary & { messages: ConversationMessage[] };

/** The title of a new Conversation: the start of its first message, on one line. */
export function conversationTitle(firstMessage: string): string {
  const line = firstMessage.replace(/\s+/g, " ").trim();
  const max = CONVERSATION_LIMITS.title;
  return line.length <= max ? line : `${line.slice(0, max - 1).trimEnd()}…`;
}

/**
 * What the API streams while the Nutritionist replies: text and Proposals as they come, a safety
 * note when the finished text breaks a safe limit, then the saved reply (with its Proposals and
 * note), or an error when the model failed midway (the User's message stays saved).
 */
export type NutritionistEvent =
  | { type: "delta"; text: string }
  | { type: "proposal"; proposal: Proposal }
  | { type: "safety_note"; note: SafetyNote }
  | { type: "done"; message: ConversationMessage }
  | { type: "error" };

/** The NDJSON line for an event. */
export function nutritionistEventLine(event: NutritionistEvent): string {
  return `${JSON.stringify(event)}\n`;
}

/** The events of a streamed reply, as they arrive; lines that are not events are skipped. */
export async function* readNutritionistEvents(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<NutritionistEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = done ? "" : (lines.pop() ?? "");
      for (const line of lines) {
        const event = parseEvent(line);
        if (event) yield event;
      }
      if (done) return;
    }
  } finally {
    reader.releaseLock();
  }
}

function parseEvent(line: string): NutritionistEvent | null {
  if (!line.trim()) return null;
  try {
    const value = JSON.parse(line) as { type?: unknown };
    return value && typeof value === "object" && typeof value.type === "string"
      ? (value as NutritionistEvent)
      : null;
  } catch {
    return null;
  }
}
