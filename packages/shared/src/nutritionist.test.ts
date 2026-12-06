import { describe, expect, it } from "vitest";
import {
  CONVERSATION_LIMITS,
  conversationTitle,
  type NutritionistEvent,
  nutritionistEventLine,
  readNutritionistEvents,
} from "./nutritionist.js";

function streamOf(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
}

async function collect(stream: ReadableStream<Uint8Array>) {
  const events: NutritionistEvent[] = [];
  for await (const event of readNutritionistEvents(stream)) events.push(event);
  return events;
}

describe("readNutritionistEvents", () => {
  it("reads the events written by nutritionistEventLine", async () => {
    const message = {
      id: "m1",
      role: "assistant" as const,
      text: "Hi there",
      proposals: [],
      safetyNote: null,
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    const lines = [
      nutritionistEventLine({ type: "delta", text: "Hi" }),
      nutritionistEventLine({ type: "delta", text: " there" }),
      nutritionistEventLine({ type: "done", message }),
    ];

    expect(await collect(streamOf(lines))).toEqual([
      { type: "delta", text: "Hi" },
      { type: "delta", text: " there" },
      { type: "done", message },
    ]);
  });

  it("joins lines split across chunks, including multi-byte characters", async () => {
    const line = nutritionistEventLine({ type: "delta", text: "Привет 🍅\nновая строка" });
    const bytes = new TextEncoder().encode(line);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        // Byte by byte: splits every character and the line.
        for (const byte of bytes) controller.enqueue(new Uint8Array([byte]));
        controller.close();
      },
    });

    expect(await collect(stream)).toEqual([{ type: "delta", text: "Привет 🍅\nновая строка" }]);
  });

  it("reads a last line without a newline and skips lines that are not events", async () => {
    expect(await collect(streamOf(['not json\n{"x":1}\n\n{"type":"error"}']))).toEqual([
      { type: "error" },
    ]);
  });
});

describe("conversationTitle", () => {
  it("is the first message on one line", () => {
    expect(conversationTitle("  How much protein\n do I need?  ")).toBe(
      "How much protein do I need?",
    );
  });

  it("is cut to the title limit with an ellipsis", () => {
    const title = conversationTitle("word ".repeat(40));
    expect(title.length).toBeLessThanOrEqual(CONVERSATION_LIMITS.title);
    expect(title.endsWith("…")).toBe(true);
  });
});
