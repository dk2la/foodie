import {
  type ConversationMessage,
  type Proposal,
  readNutritionistEvents,
  type SafetyNote,
} from "@foodie/shared";
import { aiRefusal } from "./ai-errors";

// Sending a message to the Nutritionist and reading the streamed reply (ADR 0043). Kept free
// of React Native so it can be tested on its own.

type Fetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

/** The reply stopped midway or never came; the User's message may already be saved. */
export class NutritionistReplyError extends Error {}

/**
 * Sends `text` to the Conversation (created by the API if new) and calls `onDelta` with the
 * reply so far as it streams, `onProposal` with each Proposal it makes, and `onSafetyNote` when
 * the finished text breaks a safe limit. Resolves to the saved reply. Throws `AiRefusedError` on a Quota
 * or AI being off, `NutritionistReplyError` when the reply failed, and the fetch's error when
 * offline or stopped through `signal`. A 403 `pro_required` is handled by the session fetch.
 */
export async function sendNutritionistMessage({
  fetch,
  apiUrl,
  conversationId,
  text,
  today,
  onDelta,
  onProposal,
  onSafetyNote,
  signal,
}: {
  /** A session fetch whose response body streams (`expo/fetch` in the app). */
  fetch: Fetch;
  apiUrl: string;
  conversationId: string;
  text: string;
  /** The device's calendar date, YYYY-MM-DD: the Nutritionist sees the Meal Plan from it. */
  today: string;
  onDelta: (replySoFar: string) => void;
  onProposal?: (proposal: Proposal) => void;
  onSafetyNote?: (note: SafetyNote) => void;
  signal?: AbortSignal;
}): Promise<ConversationMessage> {
  const res = await fetch(`${apiUrl}/conversations/${conversationId}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" },
    body: JSON.stringify({ text, today }),
    signal,
  });
  if (res.status !== 200 || !res.body) {
    throw aiRefusal(res.status) ?? new NutritionistReplyError(`HTTP ${res.status}`);
  }

  let reply = "";
  for await (const event of readNutritionistEvents(res.body)) {
    if (event.type === "delta") {
      reply += event.text;
      onDelta(reply);
    } else if (event.type === "proposal") {
      onProposal?.(event.proposal);
    } else if (event.type === "safety_note") {
      onSafetyNote?.(event.note);
    } else if (event.type === "done") {
      return event.message;
    } else if (event.type === "error") {
      break;
    }
  }
  throw new NutritionistReplyError("The reply stopped before it was done");
}

/** A translation key and its values: one line of a safety note. */
export type SafetyNoteText = {
  key:
    | "nutritionist.safetyNote.calories"
    | "nutritionist.safetyNote.pace"
    | "nutritionist.safetyNote.paceKg";
  values: Record<string, number>;
};

/** What a safety note says: for each safe limit the reply broke, the limit itself. */
export function safetyNoteTexts(note: SafetyNote): SafetyNoteText[] {
  return note.limits.map((l): SafetyNoteText => {
    if (l.limit === "min_calories") {
      return { key: "nutritionist.safetyNote.calories", values: { calories: l.calories } };
    }
    return l.kgPerWeek === null
      ? { key: "nutritionist.safetyNote.pace", values: { percent: l.percentPerWeek } }
      : {
          key: "nutritionist.safetyNote.paceKg",
          values: { percent: l.percentPerWeek, kg: l.kgPerWeek },
        };
  });
}
