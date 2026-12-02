/** The UI languages. English Product names are the USDA names in `products`. */
export const LANGUAGES = ["en", "ru", "fr", "es", "zh", "pt", "de", "it", "ja", "ko"] as const;

export type Language = (typeof LANGUAGES)[number];

/** Languages whose Product names are translated and live in `product_names`. */
export type TranslatedLanguage = Exclude<Language, "en">;

export const TRANSLATED_LANGUAGES = LANGUAGES.filter((l): l is TranslatedLanguage => l !== "en");

export function isLanguage(value: string): value is Language {
  return (LANGUAGES as readonly string[]).includes(value);
}

/**
 * Postgres text search configuration per language: stemming where Postgres ships one,
 * plain lower-cased words otherwise (Chinese, Japanese and Korean rely on substring matching).
 */
export const TEXT_SEARCH_CONFIGS: Record<Language, string> = {
  en: "english",
  ru: "russian",
  fr: "french",
  es: "spanish",
  pt: "portuguese",
  de: "german",
  it: "italian",
  zh: "simple",
  ja: "simple",
  ko: "simple",
};
