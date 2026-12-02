// UI languages, each named in itself so a user can find their own in any UI language.
export const LANGUAGES = [
  { code: "en", name: "English" },
  { code: "ru", name: "Русский" },
  { code: "fr", name: "Français" },
  { code: "es", name: "Español" },
  { code: "zh", name: "中文" },
  { code: "pt", name: "Português" },
  { code: "de", name: "Deutsch" },
  { code: "it", name: "Italiano" },
  { code: "ja", name: "日本語" },
  { code: "ko", name: "한국어" },
] as const;

export type Language = (typeof LANGUAGES)[number]["code"];

export const DEFAULT_LANGUAGE: Language = "en";

export function isLanguage(code: string | null | undefined): code is Language {
  return LANGUAGES.some((l) => l.code === code);
}

/**
 * The language the UI starts in: the one the user picked, else the first supported
 * system language (ISO 639-1 codes in preference order), else English.
 */
export function resolveLanguage(
  saved: string | undefined,
  systemLanguageCodes: readonly (string | null)[],
): Language {
  if (isLanguage(saved)) return saved;
  return systemLanguageCodes.find(isLanguage) ?? DEFAULT_LANGUAGE;
}
