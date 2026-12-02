import type { Language } from "./languages";
import de from "./locales/de.json";
import en from "./locales/en.json";
import es from "./locales/es.json";
import fr from "./locales/fr.json";
import it from "./locales/it.json";
import ja from "./locales/ja.json";
import ko from "./locales/ko.json";
import pt from "./locales/pt.json";
import ru from "./locales/ru.json";
import zh from "./locales/zh.json";

// English is the source of truth for keys; every other file must have the same ones.
export const resources = {
  en: { translation: en },
  ru: { translation: ru },
  fr: { translation: fr },
  es: { translation: es },
  zh: { translation: zh },
  pt: { translation: pt },
  de: { translation: de },
  it: { translation: it },
  ja: { translation: ja },
  ko: { translation: ko },
} satisfies Record<Language, { translation: typeof en }>;
