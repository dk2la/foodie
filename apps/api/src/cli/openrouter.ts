import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { generateText, Output } from "ai";
import type { Ask } from "../catalog-generation.js";

/** The model offline catalog scripts use unless told otherwise. */
export const DEFAULT_MODEL = "anthropic/claude-sonnet-4.5";

/**
 * An `Ask` backed by an OpenRouter model, with the dollars spent so far. Needs
 * OPENROUTER_API_KEY, which the GitHub Actions workflows pass from the repository secrets.
 */
export function openRouterAsk(modelId: string): { ask: Ask; costUsd: () => number } {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) throw new Error("OPENROUTER_API_KEY is not set");
  const openrouter = createOpenRouter({ apiKey, appName: "Foodie" });
  let costUsd = 0;
  const ask: Ask = async ({ schema, system, prompt }) => {
    const { output } = await generateText({
      model: openrouter(modelId, { usage: { include: true } }),
      output: Output.object({ schema }),
      system,
      prompt,
      onStepEnd: (step) => {
        const cost = (
          step.providerMetadata?.openrouter as { usage?: { cost?: unknown } } | undefined
        )?.usage?.cost;
        if (typeof cost === "number") costUsd += cost;
      },
    });
    return output;
  };
  return { ask, costUsd: () => costUsd };
}
