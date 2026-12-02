import { isLanguage, type Language, RECIPE_LIMITS } from "@foodie/shared";
import { type HTMLElement, parse } from "node-html-parser";

/** A Recipe as a page describes it in schema.org markup, before any parsing of its lines. */
export type SchemaOrgRecipe = {
  title: string;
  description: string;
  author: string | null;
  /** The page's language when it is a UI language, else null. */
  language: Language | null;
  servings: number | null;
  prepMinutes: number | null;
  cookMinutes: number | null;
  totalMinutes: number | null;
  cuisine: string | null;
  /** Ingredient lines as written, e.g. "1 ½ cups flour, sifted". */
  ingredients: string[];
  steps: string[];
};

type Node = Record<string, unknown>;

/**
 * Reads the first schema.org/Recipe from a page: JSON-LD first, then microdata. Images are
 * deliberately not read: third-party images are not copied. Null when the page has no Recipe.
 */
export function readSchemaOrgRecipe(html: string): SchemaOrgRecipe | null {
  const root = parse(html);
  const node = fromJsonLd(root) ?? fromMicrodata(root);
  if (!node) return null;

  const title = text(node.name ?? node.headline).slice(0, RECIPE_LIMITS.title);
  if (!title) return null;
  const pageLanguage = root.querySelector("html")?.getAttribute("lang");
  const language = (text(node.inLanguage) || pageLanguage || "").slice(0, 2).toLowerCase();
  const cuisine = text(node.recipeCuisine).slice(0, RECIPE_LIMITS.cuisine);

  return {
    title,
    description: text(node.description).slice(0, RECIPE_LIMITS.description),
    author: authorOf(node.author),
    language: isLanguage(language) ? language : null,
    servings: servingsOf(node.recipeYield),
    prepMinutes: minutesOf(node.prepTime),
    cookMinutes: minutesOf(node.cookTime),
    totalMinutes: minutesOf(node.totalTime),
    cuisine: cuisine || null,
    ingredients: list(node.recipeIngredient ?? node.ingredients)
      .map(text)
      .filter(Boolean)
      .slice(0, RECIPE_LIMITS.ingredientsPerGroup),
    steps: stepsOf(node.recipeInstructions)
      .map((s) => s.slice(0, RECIPE_LIMITS.stepText))
      .slice(0, RECIPE_LIMITS.steps),
  };
}

function fromJsonLd(root: HTMLElement): Node | null {
  for (const script of root.querySelectorAll('script[type="application/ld+json"]')) {
    let data: unknown;
    try {
      data = JSON.parse(script.rawText);
    } catch {
      continue; // Broken blocks are common; another may still hold the Recipe.
    }
    const recipe = findRecipe(data, 0);
    if (recipe) return recipe;
  }
  return null;
}

/** Searches arrays, @graph and nested objects (e.g. WebPage.mainEntity) for a Recipe. */
function findRecipe(value: unknown, depth: number): Node | null {
  if (depth > 6 || !value || typeof value !== "object") return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findRecipe(item, depth + 1);
      if (found) return found;
    }
    return null;
  }
  const node = value as Node;
  if (list(node["@type"]).some(isRecipeType)) return node;
  for (const child of Object.values(node)) {
    const found = findRecipe(child, depth + 1);
    if (found) return found;
  }
  return null;
}

function isRecipeType(type: unknown): boolean {
  return typeof type === "string" && /(?:^|[/:])Recipe$/.test(type);
}

function fromMicrodata(root: HTMLElement): Node | null {
  const scope = root
    .querySelectorAll("[itemscope]")
    .find((el) => (el.getAttribute("itemtype") ?? "").split(/\s+/).some(isRecipeType));
  return scope ? readItem(scope) : null;
}

/** A microdata item as a JSON-LD-like node: every property is an array of values. */
function readItem(scope: HTMLElement): Node {
  const node: Record<string, unknown[]> = {};
  const walk = (el: HTMLElement) => {
    for (const child of el.childNodes) {
      if (!isElement(child)) continue;
      const props = child.getAttribute("itemprop");
      const nested = child.hasAttribute("itemscope");
      if (props) {
        const value = nested ? readItem(child) : propertyValue(child);
        for (const prop of props.split(/\s+/).filter(Boolean)) {
          node[prop] ??= [];
          node[prop].push(value);
        }
      }
      if (!nested) walk(child);
    }
  };
  walk(scope);
  return { "@type": scope.getAttribute("itemtype"), ...node };
}

function isElement(node: unknown): node is HTMLElement {
  return typeof (node as HTMLElement).getAttribute === "function";
}

function propertyValue(el: HTMLElement): string {
  const attribute: Record<string, string> = {
    meta: "content",
    time: "datetime",
    a: "href",
    link: "href",
    img: "src",
    data: "value",
  };
  const name = attribute[el.tagName.toLowerCase()];
  return (name ? el.getAttribute(name) : undefined) ?? el.text;
}

function list(value: unknown): unknown[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

/** Plain text of a value: entities decoded, tags stripped, whitespace collapsed. */
function text(value: unknown): string {
  const first = list(value)[0];
  if (typeof first === "number") return String(first);
  if (typeof first === "object" && first) {
    const node = first as Node;
    return text(node.name ?? node.text ?? node["@value"]);
  }
  if (typeof first !== "string") return "";
  return parse(first).textContent.replace(/\s+/g, " ").trim();
}

/** Text that keeps its line breaks, for instructions written as one block. */
function lines(value: string): string[] {
  const withBreaks = value.replace(/<br\s*\/?>|<\/(?:p|li|div)>/gi, "\n");
  return parse(withBreaks)
    .textContent.split(/\n+/)
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

function stepsOf(value: unknown, depth = 0): string[] {
  if (depth > 4) return [];
  return list(value).flatMap((item): string[] => {
    if (typeof item === "string") return lines(item);
    if (!item || typeof item !== "object") return [];
    const node = item as Node;
    if (node.itemListElement) return stepsOf(node.itemListElement, depth + 1);
    const step = text(node.text ?? node.name);
    return step ? [step] : [];
  });
}

function authorOf(value: unknown): string | null {
  const names = list(value).map(text).filter(Boolean);
  return names.length ? names.join(", ").slice(0, 200) : null;
}

/** "4", 4, "4 servings", ["4", "4 servings"] -> 4. */
function servingsOf(value: unknown): number | null {
  for (const item of list(value)) {
    const match = String(typeof item === "object" ? text(item) : item).match(/\d+/);
    const servings = match ? Number(match[0]) : 0;
    if (servings >= 1 && servings <= RECIPE_LIMITS.servings) return servings;
  }
  return null;
}

/** ISO 8601 duration ("PT1H15M", "P1DT2H") -> minutes. */
function minutesOf(value: unknown): number | null {
  const match = text(value).match(
    /^P(?:(\d+(?:\.\d+)?)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i,
  );
  if (!match) return null;
  const [, days, hours, minutes, seconds] = match.map((m) => Number(m ?? 0));
  const total = Math.round(
    (days ?? 0) * 1440 + (hours ?? 0) * 60 + (minutes ?? 0) + (seconds ?? 0) / 60,
  );
  return total > 0 && total <= RECIPE_LIMITS.minutes ? total : null;
}
