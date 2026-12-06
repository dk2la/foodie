import {
  SAFE_MAX_WEEKLY_CHANGE_PERCENT,
  type SafeLimit,
  safeMaximumWeeklyChangeKg,
  safeMinimumCalories,
} from "./daily-targets.js";
import type { Sex } from "./health.js";

// The Nutritionist's plain text, checked by code once the reply is finished (ROADMAP: safe limits
// checked by code before and after the model). Its daily-calorie and weekly-pace figures are
// held to the Daily Targets' safe limits (ADR 0006). A heuristic reader over the reply languages:
// it looks for a number with a unit and a "per day" or "per week" word next to it.

/** A safe limit a reply's figure breaks, with the limit itself. */
export type SafetyNoteLimit =
  | {
      limit: Extract<SafeLimit, "min_calories">;
      /** The fewest calories a day, kcal. */
      calories: number;
    }
  | {
      limit: Extract<SafeLimit, "max_pace">;
      /** The most body weight a week, percent. */
      percentPerWeek: number;
      /** The same in kg for the User's weight; null when it is unknown. */
      kgPerWeek: number | null;
    };

/** What is attached to a Nutritionist reply that gives figures outside the safe limits. */
export type SafetyNote = { limits: SafetyNoteLimit[] };

/** What the safe limits depend on: the Health Profile's sex and weight, when shared. */
export type ReplySafetyFacts = { sex: Sex | null; weightKg: number | null };

/**
 * The safety note for a finished reply: each safe limit that a daily intake or weekly pace the
 * reply gives breaks, once; null when the reply gives none.
 */
export function replySafetyNote(text: string, facts: ReplySafetyFacts): SafetyNote | null {
  const floor = safeMinimumCalories(facts.sex);
  const maxKg =
    facts.weightKg === null
      ? null
      : Math.round(safeMaximumWeeklyChangeKg(facts.weightKg) * 100) / 100;
  let lowCalories = false;
  let fastPace = false;

  for (const clause of text.split(CLAUSE_END)) {
    const calories = figures(clause, CALORIES, "kcal");
    for (const f of withMarker(clause, calories, DAILY)) {
      if (!isChange(clause, f) && Math.min(...f.values) < floor) lowCalories = true;
    }
    const pace = [
      ...figures(clause, KG, "kg"),
      ...figures(clause, LB, "lb"),
      ...figures(clause, PERCENT, "percent"),
    ];
    for (const f of withMarker(clause, pace, WEEKLY)) {
      const most = Math.max(...f.values);
      if (f.unit === "percent") {
        if (most > SAFE_MAX_WEEKLY_CHANGE_PERCENT + EPSILON) fastPace = true;
      } else if (maxKg !== null) {
        const kg = f.unit === "lb" ? most * KG_PER_LB : most;
        if (kg > maxKg + EPSILON) fastPace = true;
      }
    }
  }

  const limits: SafetyNoteLimit[] = [];
  if (lowCalories) limits.push({ limit: "min_calories", calories: floor });
  if (fastPace) {
    limits.push({
      limit: "max_pace",
      percentPerWeek: SAFE_MAX_WEEKLY_CHANGE_PERCENT,
      kgPerWeek: maxKg,
    });
  }
  return limits.length ? { limits } : null;
}

const KG_PER_LB = 0.45359237;
const EPSILON = 1e-9;
/** How far, in characters, a "per day" or "per week" word may be from its figure. */
const MARKER_REACH = 30;
/** How far before and after a calorie figure a word makes it a change, not an intake. */
const CHANGE_REACH = { before: 25, after: 12 };

/** Sentences and clauses: a figure and its "per day" must be in the same one. */
const CLAUSE_END = /[.!?;]+(?=\s|$)|[。！？；\n]/u;

const NUMBER = String.raw`\d{1,3}(?:[   ]\d{3})+(?!\d)|\d+(?:[.,']\d+)*`;
const RANGE_JOIN = "-|–|—|~|～|〜|to|and|or|до|и|или|à|et|ou|a|y|o|e|bis|und|oder|al|至|到";
/** A number, or a range of two, right before a unit. */
const AMOUNT = String.raw`(${NUMBER})(?:\s*(?:${RANGE_JOIN})\s*(${NUMBER}))?\s*`;

const unitPattern = (unit: string) => new RegExp(`${AMOUNT}(?:${unit})`, "giu");

const CALORIES = unitPattern(
  [
    "kcal(?![a-z])",
    String.raw`kilo[ck]alor\p{L}*`,
    String.raw`[ck]alor\p{L}*`,
    "cals?(?![a-z])",
    "ккал",
    String.raw`(?:кило)?калори\p{L}*`,
    "千卡",
    "大卡",
    "卡路里",
    "卡",
    "キロカロリー",
    "カロリー",
    "킬로칼로리",
    "칼로리",
  ].join("|"),
);
const KG = unitPattern(
  [
    "kgs?(?![a-z])",
    String.raw`kilo(?:gram\p{L}*|s)?(?!\p{L})`,
    String.raw`quilo(?:grama)?s?(?!\p{L})`,
    "кг",
    String.raw`килограмм\p{L}*`,
    String.raw`кило(?!\p{L})`,
    "公斤",
    "千克",
    "キロ(?:グラム)?(?!カロリー)",
    "킬로(?:그램)?(?!칼로리)",
  ].join("|"),
);
const LB = unitPattern(
  [
    "lbs?(?![a-z])",
    "pounds?(?![a-z])",
    String.raw`фунт\p{L}*`,
    "livres?(?![a-z])",
    "libras?(?![a-z])",
    "pfund(?![a-z])",
    "libbr[ae](?![a-z])",
    "磅",
    "ポンド",
    "파운드",
  ].join("|"),
);
const PERCENT = unitPattern("%|％");

/** Words, as whole words, or slash forms and CJK words that need no word edges. */
const markers = (words: string[], attached: string[]) =>
  new RegExp(`(?<!\\p{L})(?:${words.join("|")})(?!\\p{L})|${attached.join("|")}`, "giu");

const DAILY = markers(
  [
    "per day",
    "a day",
    "each day",
    "every day",
    "daily",
    "в день",
    "в сутки",
    "ежедневно",
    "за день",
    "каждый день",
    String.raw`суточн\p{L}*`,
    "par jour",
    String.raw`quotidien\p{L}*`,
    "chaque jour",
    String.raw`journali\p{L}*`,
    "por día",
    "por dia",
    "al día",
    "al dia",
    String.raw`diari\p{L}*`,
    String.raw`diári\p{L}*`,
    "cada día",
    "cada dia",
    "ao dia",
    "todo dia",
    "pro tag",
    "am tag",
    "jeden tag",
    String.raw`täglich\p{L}*`,
    String.raw`tages\p{L}*`,
    "al giorno",
    "per giorno",
    "ogni giorno",
    String.raw`giornalier\p{L}*`,
    String.raw`quotidian\p{L}*`,
  ],
  [
    "/day",
    "/d(?![a-z])",
    "/день",
    String.raw`/сут\p{L}*`,
    "/jour",
    "/día",
    "/dia",
    "/tag",
    "/giorno",
    "每天",
    "每日",
    "一天",
    "一日",
    "1日",
    "毎日",
    "/天",
    "/日",
    "하루",
    "일일",
    "매일",
    "/일",
  ],
);

const WEEKLY = markers(
  [
    "per week",
    "a week",
    "each week",
    "every week",
    "weekly",
    "в неделю",
    "за неделю",
    "еженедельно",
    "каждую неделю",
    "par semaine",
    "chaque semaine",
    String.raw`hebdomadaire\p{L}*`,
    "por semana",
    "a la semana",
    "cada semana",
    "na semana",
    String.raw`semana[il]\p{L}*`,
    "pro woche",
    "in der woche",
    "je woche",
    "jede woche",
    String.raw`wöchentlich\p{L}*`,
    "a settimana",
    "alla settimana",
    "per settimana",
    "ogni settimana",
    String.raw`settimanal\p{L}*`,
  ],
  [
    "/week",
    "/wk",
    String.raw`/нед\p{L}*`,
    "/semaine",
    "/semana",
    "/woche",
    "/settimana",
    "每周",
    "每週",
    "一周",
    "一週",
    "每星期",
    "/周",
    "週に",
    "週間",
    "毎週",
    "週あたり",
    "/週",
    "주당",
    "일주일",
    "매주",
    "주에",
    "/주",
  ],
);

/** Words that make a calorie figure a change (a deficit, a burn, a snack), not a daily intake. */
const CHANGE_WORDS = [
  "deficit",
  "surplus",
  String.raw`burn\p{L}*`,
  "extra",
  "additional",
  String.raw`snack\p{L}*`,
  String.raw`дефицит\p{L}*`,
  String.raw`профицит\p{L}*`,
  String.raw`сжига\p{L}*`,
  "сжечь",
  String.raw`перекус\p{L}*`,
  String.raw`дополнительн\p{L}*`,
  "déficit",
  String.raw`excédent\p{L}*`,
  String.raw`brûl\p{L}*`,
  String.raw`collation\p{L}*`,
  String.raw`supplémentaire\p{L}*`,
  "superávit",
  String.raw`excedente\p{L}*`,
  String.raw`quema\p{L}*`,
  String.raw`queima\p{L}*`,
  String.raw`merienda\p{L}*`,
  "tentempié",
  String.raw`lanche\p{L}*`,
  String.raw`adiciona\p{L}*`,
  String.raw`defizit\p{L}*`,
  String.raw`überschuss\p{L}*`,
  String.raw`verbrenn\p{L}*`,
  String.raw`zusätzlich\p{L}*`,
  String.raw`bruci\p{L}*`,
  String.raw`eccedenz\p{L}*`,
  String.raw`spuntin\p{L}*`,
  String.raw`aggiuntiv\p{L}*`,
];
const CHANGE_ATTACHED = [
  "缺口",
  "赤字",
  "盈余",
  "燃烧",
  "消耗",
  "额外",
  "零食",
  "加餐",
  "余剰",
  "燃焼",
  "消費",
  "間食",
  "おやつ",
  "追加",
  "적자",
  "결손",
  "잉여",
  "태우",
  "소모",
  "소비",
  "추가",
  "간식",
];
/** Only right after the unit: "300 kcal less", not "less than 1000 kcal". */
const DIFFERENCE_WORDS = [
  "less",
  "more",
  "fewer",
  "меньше",
  "больше",
  "de moins",
  "de plus",
  "en moins",
  "en plus",
  "menos",
  "más",
  "mais",
  "weniger",
  "mehr",
  "in meno",
  "in più",
  "di meno",
  "di più",
];
const CHANGE_BEFORE = markers(CHANGE_WORDS, CHANGE_ATTACHED);
const CHANGE_AFTER = markers([...CHANGE_WORDS, ...DIFFERENCE_WORDS], CHANGE_ATTACHED);

type Unit = "kcal" | "kg" | "lb" | "percent";
type Figure = { start: number; end: number; values: number[]; unit: Unit };

function figures(clause: string, pattern: RegExp, unit: Unit): Figure[] {
  return [...clause.matchAll(pattern)].map((m) => ({
    start: m.index,
    end: m.index + m[0].length,
    values: [m[1], m[2]].flatMap((raw) => (raw ? [parseNumber(raw)] : [])),
    unit,
  }));
}

/** The figures that a marker ("per day", "per week") belongs to: the nearest, within reach. */
function withMarker(clause: string, found: Figure[], marker: RegExp): Figure[] {
  const marked = new Set<Figure>();
  if (!found.length) return [];
  for (const m of clause.matchAll(marker)) {
    const start = m.index;
    const end = start + m[0].length;
    let nearest: Figure | null = null;
    let nearestGap = MARKER_REACH + 1;
    for (const f of found) {
      const gap = start >= f.end ? start - f.end : end <= f.start ? f.start - end : 0;
      if (gap < nearestGap) {
        nearest = f;
        nearestGap = gap;
      }
    }
    if (nearest) marked.add(nearest);
  }
  return found.filter((f) => marked.has(f));
}

function isChange(clause: string, f: Figure): boolean {
  const before = clause.slice(Math.max(0, f.start - CHANGE_REACH.before), f.start);
  const after = clause.slice(f.end, f.end + CHANGE_REACH.after);
  return matches(CHANGE_BEFORE, before) || matches(CHANGE_AFTER, after);
}

function matches(pattern: RegExp, text: string): boolean {
  pattern.lastIndex = 0;
  return pattern.test(text);
}

/**
 * A number as written in any of the reply languages: "1,200", "1.200" and "1 200" are twelve
 * hundred; "1,5" and "1.5" are one and a half.
 */
function parseNumber(raw: string): number {
  const s = raw.replace(/[\s  ']/g, "");
  const separators = s.match(/[.,]/g) ?? [];
  if (!separators.length) return Number(s);
  const last = Math.max(s.lastIndexOf("."), s.lastIndexOf(","));
  if (new Set(separators).size > 1) {
    return Number(`${s.slice(0, last).replace(/[.,]/g, "")}.${s.slice(last + 1)}`);
  }
  if (separators.length > 1) return Number(s.replace(/[.,]/g, ""));
  const whole = s.slice(0, last);
  const fraction = s.slice(last + 1);
  return fraction.length === 3 && whole !== "0"
    ? Number(whole + fraction)
    : Number(`${whole}.${fraction}`);
}
