import type { Language } from "@foodie/shared";
import type { PushMessage } from "../push.js";

// The push an AI Import sends when its job finishes (ADR 0057), in the language the Recipe is
// written in (the User's UI language when the import started).

/** The Android channel the app creates for import notifications. */
export const IMPORTS_CHANNEL = "imports";

type Texts = { readyTitle: string; readyBody: string; failedTitle: string; failedBody: string };

const TEXTS: Record<Language, Texts> = {
  en: {
    readyTitle: "Recipe imported",
    readyBody: "“{title}” is ready to review.",
    failedTitle: "Import didn't work",
    failedBody: "We couldn't get a recipe from it. Open Foodie to see why.",
  },
  ru: {
    readyTitle: "Рецепт импортирован",
    readyBody: "«{title}» готов к проверке.",
    failedTitle: "Импорт не удался",
    failedBody: "Не получилось достать рецепт. Откройте Foodie, чтобы узнать почему.",
  },
  fr: {
    readyTitle: "Recette importée",
    readyBody: "« {title} » est prête à être vérifiée.",
    failedTitle: "L'import a échoué",
    failedBody: "Impossible d'en tirer une recette. Ouvrez Foodie pour savoir pourquoi.",
  },
  es: {
    readyTitle: "Receta importada",
    readyBody: "«{title}» está lista para revisar.",
    failedTitle: "La importación falló",
    failedBody: "No pudimos sacar una receta. Abre Foodie para ver por qué.",
  },
  zh: {
    readyTitle: "食谱已导入",
    readyBody: "“{title}”已可查看。",
    failedTitle: "导入失败",
    failedBody: "未能从中获取食谱。打开 Foodie 查看原因。",
  },
  pt: {
    readyTitle: "Receita importada",
    readyBody: "“{title}” está pronta para revisar.",
    failedTitle: "A importação falhou",
    failedBody: "Não conseguimos obter uma receita. Abra o Foodie para ver porquê.",
  },
  de: {
    readyTitle: "Rezept importiert",
    readyBody: "„{title}“ ist bereit zur Prüfung.",
    failedTitle: "Import fehlgeschlagen",
    failedBody: "Daraus ließ sich kein Rezept gewinnen. Öffne Foodie, um den Grund zu sehen.",
  },
  it: {
    readyTitle: "Ricetta importata",
    readyBody: "«{title}» è pronta da rivedere.",
    failedTitle: "Importazione non riuscita",
    failedBody: "Non siamo riusciti a ricavarne una ricetta. Apri Foodie per vedere perché.",
  },
  ja: {
    readyTitle: "レシピを取り込みました",
    readyBody: "「{title}」を確認できます。",
    failedTitle: "取り込めませんでした",
    failedBody: "レシピを取得できませんでした。Foodie を開いて理由を確認してください。",
  },
  ko: {
    readyTitle: "레시피를 가져왔어요",
    readyBody: "‘{title}’을(를) 확인할 수 있어요.",
    failedTitle: "가져오지 못했어요",
    failedBody: "레시피를 찾지 못했어요. Foodie를 열어 이유를 확인하세요.",
  },
};

/** A ready job's push: opens its Import Draft. */
export function importReadyPush(language: Language, draftId: string, title: string): PushMessage {
  const texts = TEXTS[language];
  return {
    title: texts.readyTitle,
    body: texts.readyBody.replace("{title}", title),
    url: `/imports/drafts/${draftId}`,
    channelId: IMPORTS_CHANNEL,
    type: "importReady",
  };
}

/** A failed job's push: opens Recipes, which lists the failed import and why. */
export function importFailedPush(language: Language): PushMessage {
  const texts = TEXTS[language];
  return {
    title: texts.failedTitle,
    body: texts.failedBody,
    url: "/recipes",
    channelId: IMPORTS_CHANNEL,
    type: "importReady",
  };
}
