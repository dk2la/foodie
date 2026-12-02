import { LANGUAGES, type Language } from "@foodie/shared";

/** Languages whose Product names are translated and live in `product_names`; English is `products.name`. */
export type TranslatedLanguage = Exclude<Language, "en">;

export const TRANSLATED_LANGUAGES = LANGUAGES.filter((l): l is TranslatedLanguage => l !== "en");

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
