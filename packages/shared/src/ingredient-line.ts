import { RECIPE_LIMITS } from "./recipe.js";
import { type Quantity, roundForCooking, type Unit } from "./units.js";

// Breaks a free-text ingredient line ("1 ½ cups flour, sifted") into quantity, metric unit,
// name and note. Deterministic and multilingual; Import uses it before matching to Products.

export type ParsedIngredientLine = {
  /** Metric quantity, or null when the line has none ("salt to taste"). */
  quantity: Quantity | null;
  /** What to match to a Product, e.g. "flour". */
  name: string;
  /** Prep note, e.g. "sifted", "to taste". */
  note: string | null;
};

/** Unit aliases in the UI languages, each with its metric unit and the factor to it. */
const UNIT_ALIASES: [Unit, number, string[]][] = [
  [
    "g",
    1,
    [
      "g",
      "gr",
      "gram",
      "grams",
      "gramm",
      "gramme",
      "grammes",
      "grammi",
      "grammo",
      "gramo",
      "gramos",
      "grama",
      "gramas",
      "г",
      "гр",
      "грамм",
      "грамма",
      "граммов",
      "克",
      "グラム",
      "그램",
    ],
  ],
  [
    "kg",
    1,
    [
      "kg",
      "kilo",
      "kilos",
      "kilogram",
      "kilograms",
      "kilogramm",
      "kilogramme",
      "kilogrammes",
      "kilogramo",
      "kilogramos",
      "кг",
      "килограмм",
      "килограмма",
      "килограммов",
      "公斤",
      "千克",
      "キロ",
      "キログラム",
      "킬로그램",
      "킬로",
    ],
  ],
  [
    "ml",
    1,
    [
      "ml",
      "millilitre",
      "millilitres",
      "milliliter",
      "milliliters",
      "mililitro",
      "mililitros",
      "millilitro",
      "millilitri",
      "мл",
      "миллилитр",
      "миллилитров",
      "毫升",
      "ミリリットル",
      "밀리리터",
    ],
  ],
  ["ml", 100, ["dl", "deciliter", "decilitre", "дл"]],
  ["ml", 10, ["cl", "centilitre", "centiliter"]],
  [
    "l",
    1,
    [
      "l",
      "litre",
      "litres",
      "liter",
      "liters",
      "litro",
      "litros",
      "litri",
      "литр",
      "литра",
      "литров",
      "л",
      "升",
      "公升",
      "リットル",
      "리터",
    ],
  ],
  [
    "tsp",
    1,
    [
      "tsp",
      "tsps",
      "teaspoon",
      "teaspoons",
      "ч. л.",
      "ч.л.",
      "чайная ложка",
      "чайной ложки",
      "чайные ложки",
      "чайных ложек",
      "tl",
      "teelöffel",
      "c. à c.",
      "c.à.c.",
      "càc",
      "cuillère à café",
      "cuillères à café",
      "cdta",
      "cdtas",
      "cucharadita",
      "cucharaditas",
      "cucchiaino",
      "cucchiaini",
      "colher de chá",
      "colheres de chá",
      "小さじ",
      "茶匙",
      "小勺",
      "작은술",
      "티스푼",
    ],
  ],
  [
    "tbsp",
    1,
    [
      "tbsp",
      "tbsps",
      "tbs",
      "tbl",
      "tablespoon",
      "tablespoons",
      "ст. л.",
      "ст.л.",
      "столовая ложка",
      "столовой ложки",
      "столовые ложки",
      "столовых ложек",
      "el",
      "esslöffel",
      "c. à s.",
      "c.à.s.",
      "càs",
      "cuillère à soupe",
      "cuillères à soupe",
      "cda",
      "cdas",
      "cucharada",
      "cucharadas",
      "cucchiaio",
      "cucchiai",
      "colher de sopa",
      "colheres de sopa",
      "大さじ",
      "汤匙",
      "大勺",
      "큰술",
      "테이블스푼",
    ],
  ],
  [
    "pcs",
    1,
    [
      "pc",
      "pcs",
      "piece",
      "pieces",
      "шт",
      "штука",
      "штуки",
      "штук",
      "stück",
      "stk",
      "pièce",
      "pièces",
      "pieza",
      "piezas",
      "pezzo",
      "pezzi",
      "unidade",
      "unidades",
      "个",
      "個",
      "颗",
      "개",
    ],
  ],
  // US cup; Russian, Japanese and Korean cups are 200 ml.
  [
    "ml",
    240,
    [
      "cup",
      "cups",
      "tasse",
      "tassen",
      "tasses",
      "taza",
      "tazas",
      "tazza",
      "tazze",
      "xícara",
      "xícaras",
      "杯",
    ],
  ],
  ["ml", 200, ["стакан", "стакана", "стаканов", "カップ", "컵"]],
  ["ml", 29.5735, ["fl oz", "fl. oz", "fluid ounce", "fluid ounces"]],
  ["g", 28.3495, ["oz", "ounce", "ounces"]],
  ["g", 453.592, ["lb", "lbs", "pound", "pounds"]],
];

type UnitAlias = { alias: string; unit: Unit; factor: number };

/** Longest first, so "cups" wins over "cup" and "ст. л." over anything shorter. */
const ALIASES: UnitAlias[] = UNIT_ALIASES.flatMap(([unit, factor, aliases]) =>
  aliases.map((alias) => ({ alias, unit, factor })),
).sort((a, b) => b.alias.length - a.alias.length);

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

const UNICODE_FRACTIONS: Record<string, number> = {
  "½": 1 / 2,
  "⅓": 1 / 3,
  "⅔": 2 / 3,
  "¼": 1 / 4,
  "¾": 3 / 4,
  "⅕": 1 / 5,
  "⅖": 2 / 5,
  "⅗": 3 / 5,
  "⅘": 4 / 5,
  "⅙": 1 / 6,
  "⅚": 5 / 6,
  "⅛": 1 / 8,
  "⅜": 3 / 8,
  "⅝": 5 / 8,
  "⅞": 7 / 8,
};
const FRACTION_CHARS = Object.keys(UNICODE_FRACTIONS).join("");

/** One amount: "1 ½", "1½", "1 1/2", "1/2", "1.5", "1,5" or "½". */
const AMOUNT = String.raw`(?:\d+\s*[${FRACTION_CHARS}]|\d+\s+\d+\s*[/⁄]\s*\d+|\d+\s*[/⁄]\s*\d+|\d+(?:[.,]\d+)?|[${FRACTION_CHARS}])`;
/** An amount or a range of two: "2-3", "2 to 3", "2 bis 3", "2 до 3". */
const AMOUNT_RANGE = String.raw`(${AMOUNT})(?:\s*(?:-|–|—|to|bis|à|a|до)\s*(${AMOUNT}))?`;
const LEADING = new RegExp(`^${AMOUNT_RANGE}`, "iu");

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const UNIT_PATTERN = ALIASES.map((a) => escapeRegExp(a.alias)).join("|");
/** "Мука — 300 г", "醤油 大さじ2", "玉ねぎ 1個": the name first, then the quantity. */
const TRAILING = new RegExp(
  String.raw`^(.+?)(?:\s*[:：—–-]\s*|\s+|(?<=${CJK.source}))(?:(${UNIT_PATTERN})\.?\s*)?${AMOUNT_RANGE}\s*(?:(${UNIT_PATTERN})\.?)?$`,
  "iu",
);

const TO_TASTE = [
  "to taste",
  "as needed",
  "по вкусу",
  "nach geschmack",
  "nach belieben",
  "au goût",
  "selon le goût",
  "al gusto",
  "a gusto",
  "q.b.",
  "a gosto",
  "适量",
  "少许",
  "少々",
  "適量",
  "약간",
];

/** Words joining a unit to the name: "2 cups of milk", "250 g de farine". */
const LINKING_WORD = /^(?:of|de|d'|d’|di|del|des|du|da)\s+/iu;

export function parseIngredientLine(line: string): ParsedIngredientLine {
  const text = line
    .replace(/^[\s\-–•*·▪]+/u, "")
    .replace(/\s+/gu, " ")
    .trim();
  const notes: string[] = [];

  // Parenthesised remarks are notes: "100 g butter (softened)".
  let rest = text
    .replace(/\(([^)]*)\)/gu, (_, inner: string) => {
      if (inner.trim()) notes.push(inner.trim());
      return " ";
    })
    .replace(/\s+/gu, " ")
    .trim();

  let quantity: Quantity | null = null;
  const leading = LEADING.exec(rest);
  const trailing = leading ? null : TRAILING.exec(rest);
  if (leading) {
    const amount = rangeAmount(leading[1], leading[2]);
    let after = rest.slice(leading[0].length).trimStart();
    const unit = unitAt(after);
    if (unit) after = after.slice(unit.length).trimStart().replace(LINKING_WORD, "");
    quantity = toQuantity(amount, unit?.alias);
    rest = after;
  } else if (trailing) {
    const [, name, unitBefore, from, to, unitAfter] = trailing;
    const alias = findAlias(unitAfter ?? unitBefore);
    quantity = toQuantity(rangeAmount(from, to), alias);
    rest = name ?? "";
  }

  // A comma starts a note: "1 onion, finely chopped".
  const comma = rest.indexOf(",");
  if (comma >= 0) {
    const note = rest.slice(comma + 1).trim();
    if (note) notes.unshift(note);
    rest = rest.slice(0, comma).trim();
  }

  const lower = rest.toLowerCase();
  const toTaste = TO_TASTE.find(
    (phrase) =>
      lower.endsWith(phrase) &&
      (lower.length === phrase.length || /\s/u.test(lower[lower.length - phrase.length - 1] ?? "")),
  );
  if (toTaste) {
    notes.unshift(rest.slice(rest.length - toTaste.length));
    rest = rest.slice(0, rest.length - toTaste.length).trim();
  }

  const name = (rest || text).slice(0, RECIPE_LIMITS.ingredientName);
  const note = notes.length ? notes.join(", ").slice(0, RECIPE_LIMITS.ingredientNote) : null;
  return { quantity, name, note };
}

/** The unit alias at the start of `text`, if a whole one is there. */
function unitAt(text: string): { alias: UnitAlias; length: number } | null {
  const lower = text.toLowerCase();
  for (const alias of ALIASES) {
    if (!lower.startsWith(alias.alias)) continue;
    let length = alias.alias.length;
    const next = lower[length] ?? "";
    // "2 large eggs" is not "2 l": a Latin or Cyrillic alias must end the word.
    if (!CJK.test(alias.alias) && !alias.alias.endsWith(".") && /[\p{L}\p{N}]/u.test(next)) {
      continue;
    }
    if (next === ".") length += 1;
    return { alias, length };
  }
  return null;
}

function findAlias(text: string | undefined): UnitAlias | undefined {
  if (!text) return undefined;
  const lower = text.toLowerCase();
  return ALIASES.find((a) => a.alias === lower);
}

/** A range counts as its upper bound: enough to buy. */
function rangeAmount(from: string | undefined, to: string | undefined): number {
  return parseAmount(to ?? from ?? "");
}

function parseAmount(raw: string): number {
  const s = raw.replace(/\s+/gu, " ").trim();
  const unicode = s.match(new RegExp(`^(\\d+)?\\s*([${FRACTION_CHARS}])$`, "u"));
  if (unicode) return Number(unicode[1] ?? 0) + (UNICODE_FRACTIONS[unicode[2] ?? ""] ?? 0);
  const fraction = s.match(/^(?:(\d+) )?(\d+) ?[/⁄] ?(\d+)$/u);
  if (fraction) {
    const denominator = Number(fraction[3]);
    if (!denominator) return 0;
    return Number(fraction[1] ?? 0) + Number(fraction[2]) / denominator;
  }
  // "1,000" is a thousand; "1,5" is one and a half.
  if (/^\d{1,3},\d{3}$/u.test(s)) return Number(s.replace(",", ""));
  return Number(s.replace(",", "."));
}

function toQuantity(amount: number, alias: UnitAlias | undefined): Quantity | null {
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const unit = alias?.unit ?? "pcs";
  const factor = alias?.factor ?? 1;
  const quantity =
    factor === 1 ? { amount, unit } : roundForCooking({ amount: amount * factor, unit });
  return quantity.amount > RECIPE_LIMITS.amount ? null : quantity;
}
