import {
  type NutritionistEvent,
  nutritionistEventLine,
  type Proposal,
  type SafetyNote,
} from "@foodie/shared";
import { describe, expect, it } from "vitest";
import { AiRefusedError } from "./ai-errors";
import {
  NutritionistReplyError,
  safetyNoteTexts,
  sendNutritionistMessage,
} from "./nutritionist-chat";

const API = "https://api.example.com";
const ID = "8a4b1c0e-0000-4000-8000-000000000001";
const message = {
  id: "m1",
  role: "assistant" as const,
  text: "Eat more beans.",
  proposals: [],
  safetyNote: null,
  createdAt: "2026-01-01T00:00:00.000Z",
};

function streamed(events: NutritionistEvent[]) {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream({
      start(controller) {
        for (const event of events)
          controller.enqueue(encoder.encode(nutritionistEventLine(event)));
        controller.close();
      },
    }),
    { headers: { "Content-Type": "application/x-ndjson" } },
  );
}

function send(res: Response) {
  const requests: { url: string; init?: RequestInit }[] = [];
  const deltas: string[] = [];
  const proposals: Proposal[] = [];
  const notes: SafetyNote[] = [];
  const result = sendNutritionistMessage({
    fetch: async (input, init) => {
      requests.push({ url: String(input), init });
      return res;
    },
    apiUrl: API,
    conversationId: ID,
    text: "What about fiber?",
    today: "2026-12-02",
    onDelta: (soFar) => deltas.push(soFar),
    onProposal: (proposal) => proposals.push(proposal),
    onSafetyNote: (note) => notes.push(note),
  });
  return { result, requests, deltas, proposals, notes };
}

describe("sendNutritionistMessage", () => {
  it("posts the text and reports the reply as it grows, then resolves to the saved reply", async () => {
    const { result, requests, deltas } = send(
      streamed([
        { type: "delta", text: "Eat more " },
        { type: "delta", text: "beans." },
        { type: "done", message },
      ]),
    );

    expect(await result).toEqual(message);
    expect(deltas).toEqual(["Eat more ", "Eat more beans."]);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.url).toBe(`${API}/conversations/${ID}/messages`);
    expect(requests[0]?.init?.method).toBe("POST");
    expect(JSON.parse(String(requests[0]?.init?.body))).toEqual({
      text: "What about fiber?",
      today: "2026-12-02",
    });
  });

  it("reports each Proposal as it comes", async () => {
    const proposal: Proposal = {
      id: "p1",
      kind: "create_recipe",
      status: "pending",
      result: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      content: {
        recipe: {
          title: "Bean soup",
          description: "",
          servings: 2,
          prepMinutes: null,
          cookMinutes: null,
          totalMinutes: null,
          difficulty: null,
          cuisine: null,
          tags: [],
          source: null,
          ingredientGroups: [],
          steps: [],
        },
        nutrition: { perServing: { calories: 1, protein: 1, fat: 1, carbs: 1 }, uncounted: [] },
      },
    };
    const { result, proposals } = send(
      streamed([
        { type: "proposal", proposal },
        { type: "done", message: { ...message, proposals: [proposal] } },
      ]),
    );

    expect((await result).proposals).toEqual([proposal]);
    expect(proposals).toEqual([proposal]);
  });

  it("reports a safety note on the finished text before the saved reply", async () => {
    const note: SafetyNote = { limits: [{ limit: "min_calories", calories: 1200 }] };
    const { result, notes } = send(
      streamed([
        { type: "delta", text: "Eat 900 kcal a day." },
        { type: "safety_note", note },
        { type: "done", message: { ...message, safetyNote: note } },
      ]),
    );

    expect((await result).safetyNote).toEqual(note);
    expect(notes).toEqual([note]);
  });

  it("fails when the reply breaks off", async () => {
    const { result, deltas } = send(streamed([{ type: "delta", text: "Eat " }, { type: "error" }]));

    await expect(result).rejects.toBeInstanceOf(NutritionistReplyError);
    expect(deltas).toEqual(["Eat "]);
  });

  it("fails when the stream ends without the saved reply", async () => {
    const { result } = send(streamed([{ type: "delta", text: "Eat " }]));

    await expect(result).rejects.toBeInstanceOf(NutritionistReplyError);
  });

  it("explains a Quota or AI being off instead of a plain failure", async () => {
    const quota = send(new Response('{"error":"quota_exceeded"}', { status: 429 }));
    await expect(quota.result).rejects.toBeInstanceOf(AiRefusedError);
    expect(await quota.result.catch((e: AiRefusedError) => e.reason)).toBe("quota");

    const off = send(new Response('{"error":"ai_unavailable"}', { status: 503 }));
    expect(await off.result.catch((e: AiRefusedError) => e.reason)).toBe("unavailable");

    const other = send(new Response("{}", { status: 500 }));
    await expect(other.result).rejects.toBeInstanceOf(NutritionistReplyError);
  });
});

describe("safetyNoteTexts", () => {
  it("names each broken safe limit with the limit itself", () => {
    expect(
      safetyNoteTexts({
        limits: [
          { limit: "min_calories", calories: 1200 },
          { limit: "max_pace", percentPerWeek: 1, kgPerWeek: 0.7 },
        ],
      }),
    ).toEqual([
      { key: "nutritionist.safetyNote.calories", values: { calories: 1200 } },
      { key: "nutritionist.safetyNote.paceKg", values: { percent: 1, kg: 0.7 } },
    ]);
  });

  it("gives the pace in percent alone when the weight is unknown", () => {
    expect(
      safetyNoteTexts({ limits: [{ limit: "max_pace", percentPerWeek: 1, kgPerWeek: null }] }),
    ).toEqual([{ key: "nutritionist.safetyNote.pace", values: { percent: 1 } }]);
  });
});
