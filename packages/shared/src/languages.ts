/** UI languages (ISO 639-1), English first. The API accepts exactly these as a User's language. */
export const LANGUAGE_CODES = ["en", "ru", "fr", "es", "zh", "pt", "de", "it", "ja", "ko"] as const;

export type Language = (typeof LANGUAGE_CODES)[number];

export function isLanguage(code: unknown): code is Language {
  return LANGUAGE_CODES.some((l) => l === code);
}
