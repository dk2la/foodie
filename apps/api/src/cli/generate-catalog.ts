/**
 * Generates new Catalog Recipes with a model through OpenRouter (ADR 0033). Each Recipe is
 * matched to Products with the Products search and verified against the Products database:
 * passing ones are added to seed/catalog-recipes.json, flagged ones to seed/catalog-review.json
 * with what is wrong. Progress is saved after every Recipe. The owner reviews the result in a
 * PR before it is merged and seeded.
 *
 * Needs OPENROUTER_API_KEY and DATABASE_URL (a Postgres with Products imported:
 * `pnpm --filter @foodie/db products:import`). It runs in the "Generate Catalog" GitHub Actions
 * workflow, which takes the key from the repository secrets; it is never stored in a file.
 *
 *   pnpm --filter @foodie/api catalog:generate [--count 20] [--model anthropic/claude-sonnet-4.5]
 *     [--summary summary.md]
 */
import { appendFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { createDb, readProductSeed } from "@foodie/db";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { generateText, Output } from "ai";
import {
  type Ask,
  type GeneratedCatalogRecipe,
  generateCatalogRecipe,
  planDishes,
  productFinder,
} from "../catalog-generation.js";
import {
  CATALOG_FILE,
  REVIEW_FILE,
  readCatalogReview,
  readCatalogSeed,
  writeJsonFile,
} from "../catalog-seed.js";
import { productsByFdcId } from "../catalog-verification.js";

const DEFAULT_MODEL = "anthropic/claude-sonnet-4.5";
/** Recipes generated at the same time. */
const PARALLEL = 4;

const { values } = parseArgs({
  options: {
    count: { type: "string", default: "10" },
    model: { type: "string" },
    summary: { type: "string" },
  },
});
const count = Number(values.count);
if (!Number.isInteger(count) || count < 1) throw new Error(`--count: expected a number`);
const modelId = values.model || DEFAULT_MODEL;
const apiKey = process.env.OPENROUTER_API_KEY;
if (!apiKey) throw new Error("OPENROUTER_API_KEY is not set");
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");

const openrouter = createOpenRouter({ apiKey, appName: "Foodie" });
let costUsd = 0;
const ask: Ask = async ({ schema, system, prompt }) => {
  const { output } = await generateText({
    model: openrouter(modelId, { usage: { include: true } }),
    output: Output.object({ schema }),
    system,
    prompt,
    onStepEnd: (step) => {
      const cost = (step.providerMetadata?.openrouter as { usage?: { cost?: unknown } } | undefined)
        ?.usage?.cost;
      if (typeof cost === "number") costUsd += cost;
    },
  });
  return output;
};

const db = createDb(url, { max: 4 });
try {
  const catalog = await readCatalogSeed();
  const review = await readCatalogReview();
  const products = productsByFdcId(await readProductSeed());
  const findProducts = productFinder(db);

  const dishes = await planDishes(ask, {
    count,
    existingTitles: [...catalog, ...review.map((r) => r.seed)].map((s) => s.recipe.title),
  });
  console.log(`Planned ${dishes.length} dishes with ${modelId}`);

  const lines: string[] = [];
  for (let i = 0; i < dishes.length; i += PARALLEL) {
    const results = await Promise.allSettled(
      dishes
        .slice(i, i + PARALLEL)
        .map((dish) => generateCatalogRecipe(dish, { ask, findProducts, products })),
    );
    for (const [j, result] of results.entries()) {
      const dish = dishes[i + j];
      if (result.status === "rejected") {
        // A failed dish is simply not added; the next run may plan it again.
        console.error(`${dish?.title}: failed: ${(result.reason as Error).message}`);
        continue;
      }
      const { seed, verification } = result.value;
      if (verification.problems.length) review.push({ seed, ...verification });
      else catalog.push(seed);
      lines.push(summaryLine(result.value));
      console.log(lines.at(-1));
    }
    await writeJsonFile(CATALOG_FILE, catalog);
    await writeJsonFile(REVIEW_FILE, review);
  }

  const passed = lines.filter((l) => l.startsWith("- OK ")).length;
  const header = `Generated ${lines.length} of ${dishes.length} planned Catalog Recipes with \`${modelId}\` for $${costUsd.toFixed(2)}: ${passed} passed verification and were added to \`apps/api/seed/catalog-recipes.json\`, ${lines.length - passed} were flagged into \`apps/api/seed/catalog-review.json\`.`;
  console.log(header);
  if (values.summary) await appendFile(values.summary, `${header}\n\n${lines.join("\n")}\n`);
} finally {
  await db.close();
}

function summaryLine({ seed, verification }: GeneratedCatalogRecipe): string {
  const { perServing, gramsPerServing, problems } = verification;
  const facts = perServing
    ? `${Math.round(perServing.calories)} kcal, ${Math.round(gramsPerServing ?? 0)} g per serving`
    : "invalid";
  const title = `${seed.recipe.title} (${seed.recipe.cuisine}): ${facts}`;
  return problems.length ? `- FLAGGED ${title}. ${problems.join("; ")}` : `- OK ${title}`;
}
