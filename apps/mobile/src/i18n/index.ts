import { getLocales } from "expo-localization";
import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { storage } from "@/lib/storage";
import { DEFAULT_LANGUAGE, type Language, resolveLanguage } from "./languages";
import { resources } from "./resources";

const LANGUAGE_KEY = "language";

i18n.use(initReactI18next).init({
  resources,
  lng: resolveLanguage(
    storage.getString(LANGUAGE_KEY),
    getLocales().map((l) => l.languageCode),
  ),
  fallbackLng: DEFAULT_LANGUAGE,
  // Resources are bundled, so init synchronously and render the first frame translated.
  initAsync: false,
  interpolation: { escapeValue: false },
});

/** Switches the UI language now and keeps it across restarts. */
export function setLanguage(language: Language) {
  storage.set(LANGUAGE_KEY, language);
  void i18n.changeLanguage(language);
}

export default i18n;
