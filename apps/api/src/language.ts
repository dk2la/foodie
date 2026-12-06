import { type Db, schema } from "@foodie/db";
import { isLanguage, type Language } from "@foodie/shared";
import { and, eq, isNull, lt, or } from "drizzle-orm";

const { users } = schema;

/** Each UI language's English name, for telling a model which language to write in. */
export const LANGUAGE_NAMES: Record<Language, string> = {
  en: "English",
  ru: "Russian",
  fr: "French",
  es: "Spanish",
  zh: "Simplified Chinese",
  pt: "Portuguese",
  de: "German",
  it: "Italian",
  ja: "Japanese",
  ko: "Korean",
};

/** The User's UI language, or null if the app has never saved one. */
export async function getLanguage(
  db: Pick<Db, "select">,
  userId: string,
): Promise<Language | null> {
  const [row] = await db
    .select({ language: users.language })
    .from(users)
    .where(eq(users.id, userId));
  return isLanguage(row?.language) ? row.language : null;
}

/**
 * Saves the language chosen at `changedAt` on the device, last-write-wins (ADR 0004):
 * an edit older than the stored one (e.g. replayed from an offline queue) changes nothing.
 * A `changedAt` in the future (wrong device clock) counts as now, so it can't block later edits.
 * Returns the language stored afterwards.
 */
export async function saveLanguage(
  db: Db,
  userId: string,
  language: Language,
  changedAt: Date,
): Promise<Language | null> {
  const at = new Date(Math.min(changedAt.getTime(), Date.now()));
  await db
    .update(users)
    .set({ language, languageChangedAt: at })
    .where(
      and(
        eq(users.id, userId),
        or(isNull(users.languageChangedAt), lt(users.languageChangedAt, at)),
      ),
    );
  return getLanguage(db, userId);
}

/** Validates the body of `PUT /me/language`: `{ language, changedAt }`, `changedAt` an ISO timestamp. */
export function parseLanguageEdit(
  body: unknown,
): { language: Language; changedAt: string } | { error: string } {
  const { language, changedAt } = (body ?? {}) as Record<string, unknown>;
  if (!isLanguage(language)) return { error: "language is not supported" };
  if (typeof changedAt !== "string" || Number.isNaN(Date.parse(changedAt))) {
    return { error: "changedAt must be an ISO timestamp" };
  }
  return { language, changedAt };
}
