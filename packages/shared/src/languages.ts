/** UI languages (ISO 639-1), English first (the default). The API accepts exactly these as a User's language. */
export const LANGUAGES = ["en", "ru", "fr", "es", "zh", "pt", "de", "it", "ja", "ko"] as const;

export type Language = (typeof LANGUAGES)[number];

export function isLanguage(code: unknown): code is Language {
  return LANGUAGES.some((l) => l === code);
}
