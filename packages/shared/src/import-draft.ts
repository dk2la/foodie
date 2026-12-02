import { z } from "zod";
import type { RecipeInput } from "./recipe.js";
import { type Quantity, UNITS } from "./units.js";

// An Import Draft: what an Import produced, for the user to review and confirm. It is not a
// Personal Recipe yet and may not be a valid one (e.g. no Steps); confirming sends a
// RecipeInput built from it, usually after the user's edits.

export type ImportDraftIngredient = {
  key: string;
  /** The line as the source wrote it, e.g. "1 ½ cups flour, sifted". */
  line: string;
  name: string;
  /** The matched Product, or null for an unmatched Ingredient (ADR 0005). */
  productId: string | null;
  /** The matched Product's name in the matching language, to show next to the line. */
  productName: string | null;
  quantity: Quantity | null;
  note: string | null;
};

export type ImportDraftContent = {
  /** `url` is the page of a Site Import or the video of a video AI Import; null for pasted text. */
  source: { url: string | null; author: string | null };
  title: string;
  description: string;
  /** Null when the source does not say. */
  servings: number | null;
  prepMinutes: number | null;
  cookMinutes: number | null;
  totalMinutes: number | null;
  cuisine: string | null;
  ingredientGroups: { name: string | null; ingredients: ImportDraftIngredient[] }[];
  steps: { text: string; timerSeconds: number | null; ingredientKeys: string[] }[];
};

export type ImportDraft = ImportDraftContent & { id: string; createdAt: string };

/** An Import Draft in the list of drafts awaiting review. */
export type ImportDraftSummary = {
  id: string;
  title: string;
  /** Null for an AI Import from text. */
  sourceUrl: string | null;
  createdAt: string;
};

/** The Recipe the draft describes as it stands; Servings fall back to 1 when the source has none. */
export function importDraftToRecipeInput(draft: ImportDraftContent): RecipeInput {
  return {
    title: draft.title,
    description: draft.description,
    servings: draft.servings ?? 1,
    prepMinutes: draft.prepMinutes,
    cookMinutes: draft.cookMinutes,
    totalMinutes: draft.totalMinutes,
    cuisine: draft.cuisine,
    source: draft.source,
    ingredientGroups: draft.ingredientGroups.map((group) => ({
      name: group.name,
      ingredients: group.ingredients.map(({ key, name, productId, quantity, note }) => ({
        key,
        name,
        productId,
        quantity,
        note,
      })),
    })),
    steps: draft.steps,
  };
}

// AI Import (ADR 0045): a model reads arbitrary text and answers with this structured output,
// which the API turns into an Import Draft after matching Ingredients to Products.

const minutes = z.number().int().nonnegative().nullable();

/** What the AI Import model answers: the Recipe in the text, or null when there is none. */
export const aiImportAnswerSchema = z.object({
  recipe: z
    .object({
      title: z.string(),
      description: z.string(),
      author: z.string().nullable(),
      servings: z.number().int().positive().nullable(),
      prepMinutes: minutes,
      cookMinutes: minutes,
      totalMinutes: minutes,
      cuisine: z.string().nullable(),
      ingredientGroups: z.array(
        z.object({
          name: z.string().nullable(),
          ingredients: z.array(
            z.object({
              /** The line as the text wrote it. */
              line: z.string(),
              /** What to match to a Product, e.g. "yellow onion". */
              name: z.string(),
              /** Metric amount in `unit`; null with `unit` when the text gives none. */
              amount: z.number().positive().nullable(),
              unit: z.enum(UNITS).nullable(),
              note: z.string().nullable(),
            }),
          ),
        }),
      ),
      steps: z.array(
        z.object({
          text: z.string(),
          timerSeconds: z.number().int().positive().nullable(),
          /** 1-based positions, across all groups, of the Ingredients this Step uses. */
          ingredientNumbers: z.array(z.number().int()),
        }),
      ),
    })
    .nullable(),
});
export type AiImportAnswer = z.infer<typeof aiImportAnswerSchema>;

export const IMPORT_JOB_STATUSES = ["processing", "ready", "failed"] as const;

/** What an AI Import reads: pasted text, or a video link (its description and subtitles). */
export const IMPORT_JOB_KINDS = ["text", "video"] as const;
export type ImportJobKind = (typeof IMPORT_JOB_KINDS)[number];
export type ImportJobStatus = (typeof IMPORT_JOB_STATUSES)[number];

/**
 * Why an import job failed: no Recipe in the text, the video could not be read (private,
 * removed, or the platform blocked the download), a Quota or the AI Budget stopped it, or the
 * model failed (or the job never finished).
 */
export const IMPORT_JOB_ERRORS = [
  "no_recipe",
  "video_unavailable",
  "quota_exceeded",
  "ai_unavailable",
  "failed",
] as const;
export type ImportJobError = (typeof IMPORT_JOB_ERRORS)[number];

/** An AI Import running in the background; when `ready`, `draftId` is its Import Draft. */
export type ImportJob = {
  id: string;
  kind: ImportJobKind;
  /**
   * The video link of a video import; for pasted text, the link the text was copied from when
   * the user came from a failed import of it (else null).
   */
  sourceUrl: string | null;
  status: ImportJobStatus;
  /** Set when ready; null again once the draft is confirmed or discarded. */
  draftId: string | null;
  error: ImportJobError | null;
  createdAt: string;
};

/** Platforms a video AI Import reads, by the hosts their links use (subdomains included). */
const VIDEO_HOSTS = {
  youtube: ["youtube.com", "youtu.be"],
  tiktok: ["tiktok.com"],
  instagram: ["instagram.com"],
} as const;
export type VideoPlatform = keyof typeof VIDEO_HOSTS;

/** The video platform an http(s) link points to, or null for any other link (Site Import). */
export function videoPlatformOf(link: string): VideoPlatform | null {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase();
  for (const [platform, hosts] of Object.entries(VIDEO_HOSTS)) {
    if (hosts.some((h) => host === h || host.endsWith(`.${h}`))) return platform as VideoPlatform;
  }
  return null;
}

/**
 * Where an Import read its Recipe from, for its success rate (ADR 0010): a page (Site Import),
 * a video platform, or pasted text. Pasted text counts as text even when it names its link.
 */
export const IMPORT_SOURCES = ["site", "youtube", "tiktok", "instagram", "text"] as const;
export type ImportSource = (typeof IMPORT_SOURCES)[number];

/** The source of an AI Import job; a video link of no known platform cannot be stored. */
export function importSourceOf(job: {
  kind: ImportJobKind;
  sourceUrl: string | null;
}): ImportSource {
  if (job.kind === "text") return "text";
  const platform = job.sourceUrl ? videoPlatformOf(job.sourceUrl) : null;
  if (!platform) throw new Error(`A video import job without a video link: ${job.sourceUrl}`);
  return platform;
}
