import {
  type ImportDraft,
  type ImportDraftContent,
  type ImportJob,
  type ImportJobError,
  type ImportJobKind,
  importDraftToRecipeInput,
  type RecipeInput,
} from "@foodie/shared";
import { emptyIngredient, emptyStep } from "./recipe-form";

/**
 * The link in what the user pasted or shared: the first http(s) URL, or a bare address that
 * gets https. Null when there is none, so the app asks again without a request.
 */
export function linkFromText(text: string): string | null {
  const trimmed = text.trim();
  const candidate = /https?:\/\/\S+/i.exec(trimmed)?.[0] ?? (/\s/.test(trimmed) ? "" : trimmed);
  if (candidate === "") return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(candidate) ? candidate : `https://${candidate}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!url.hostname.includes(".")) return null;
    return withScheme;
  } catch {
    return null;
  }
}

export type SiteImportOutcome =
  | { kind: "draft"; draft: ImportDraft }
  /** The page has no schema.org/Recipe: the app offers AI Import. */
  | { kind: "no-recipe" }
  | { kind: "unavailable" }
  | { kind: "invalid-link" };

/** What `POST /imports/site` answered, as the Import screen shows it. */
export function siteImportOutcome(status: number, body: unknown): SiteImportOutcome {
  if (status === 201) return { kind: "draft", draft: body as ImportDraft };
  if (status === 400) return { kind: "invalid-link" };
  if (status === 422) {
    const error = (body as { error?: unknown } | null)?.error;
    return error === "no recipe found" ? { kind: "no-recipe" } : { kind: "unavailable" };
  }
  throw new Error(`Site Import failed with HTTP ${status}`);
}

/**
 * An Import Draft as the Recipe form's starting values, plus each Ingredient's line as the
 * source wrote it, by Ingredient key. A page without Ingredients or Steps gets an empty one.
 */
export function draftToForm(draft: ImportDraftContent): {
  input: RecipeInput;
  lines: Record<string, string>;
} {
  const input = importDraftToRecipeInput(draft);
  if (input.ingredientGroups.length === 0) {
    input.ingredientGroups = [{ name: null, ingredients: [emptyIngredient()] }];
  }
  if (input.steps.length === 0) input.steps = [emptyStep()];
  const lines: Record<string, string> = {};
  for (const group of draft.ingredientGroups) {
    for (const ingredient of group.ingredients) lines[ingredient.key] = ingredient.line;
  }
  return { input, lines };
}

/** How often the app asks about an AI Import job while it is processing. */
export const IMPORT_JOB_POLL_MS = 2000;

/** The message for a failed AI Import job, as an i18n key. */
export function importJobFailureKey(error: ImportJobError | null, kind: ImportJobKind = "text") {
  if (error === "no_recipe") {
    return kind === "video"
      ? ("import.ai.noRecipeVideo" as const)
      : ("import.ai.noRecipe" as const);
  }
  if (error === "video_unavailable") return "import.ai.videoUnavailable" as const;
  if (error === "video_too_long") return "import.ai.videoTooLong" as const;
  if (error === "quota_exceeded") return "ai.quotaReached" as const;
  if (error === "ai_unavailable") return "ai.unavailable" as const;
  return "import.ai.failed" as const;
}

/**
 * The "paste the text" fallback (ADR 0010) for a failed video import: the AI Import screen's
 * params, so the user pastes the video's description and the link stays the Recipe's Source.
 * Null when pasting would not help (a Quota or the AI Budget stopped it) or the job did not fail.
 */
export function pasteTextFallback(
  job: Pick<ImportJob, "kind" | "sourceUrl" | "status" | "error">,
): { url: string; from: "video" } | null {
  if (job.kind !== "video" || job.status !== "failed" || !job.sourceUrl) return null;
  if (job.error === "quota_exceeded" || job.error === "ai_unavailable") return null;
  return { url: job.sourceUrl, from: "video" };
}
