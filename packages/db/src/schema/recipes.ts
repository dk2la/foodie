import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { households } from "./households.js";
import { products } from "./products.js";

// A Recipe is a row in `recipes` plus its Ingredient Groups, Ingredients and Steps, each
// ordered by `position`. Ingredients are rows (not JSON) so Nutrition, the Shopping List and
// search can join them to Products (ADR 0005, ADR 0019).

/**
 * Recipe. A Personal Recipe belongs to a Household (ADR 0007); a Catalog Recipe has no
 * Household (`householdId` null) and is shared by everyone (ADR 0027).
 */
export const recipes = pgTable(
  "recipes",
  {
    id: uuid().primaryKey().defaultRandom(),
    householdId: uuid().references(() => households.id, { onDelete: "cascade" }),
    title: text().notNull(),
    description: text().notNull().default(""),
    servings: integer().notNull(),
    prepMinutes: integer(),
    cookMinutes: integer(),
    totalMinutes: integer(),
    /** "easy" | "medium" | "hard" (DIFFICULTIES in @foodie/shared). */
    difficulty: text(),
    cuisine: text(),
    tags: text().array().notNull().default(sql`'{}'::text[]`),
    /** Source: link to the original and its author. */
    sourceUrl: text(),
    sourceAuthor: text(),
    /** For a Fork: the Catalog Recipe it was copied from; null once that is gone (ADR 0033). */
    forkedFromId: uuid().references((): AnyPgColumn => recipes.id, { onDelete: "set null" }),
    /**
     * Where the photo's variants live in R2: `<photoKey>-small.webp` and `<photoKey>-large.webp`.
     * A new upload gets a new key, so stored files never change (ADR 0030). Null: no photo.
     */
    photoKey: text(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("recipes_household_id_created_at_idx").on(t.householdId, t.createdAt)],
);

/**
 * A Catalog Recipe's text in one UI language other than English (English is the Recipe's own
 * rows). Parts are keyed by the id of their row; a part missing here shows in English (ADR 0027).
 */
export const recipeTranslations = pgTable(
  "recipe_translations",
  {
    recipeId: uuid()
      .notNull()
      .references(() => recipes.id, { onDelete: "cascade" }),
    /** UI language code: ru, fr, es, zh, pt, de, it, ja, ko. */
    language: text().notNull(),
    title: text().notNull(),
    description: text().notNull().default(""),
    /** Ingredient Group id → name. */
    groupNames: jsonb().$type<Record<string, string>>().notNull().default({}),
    /** Ingredient id → name and prep note. */
    ingredients: jsonb()
      .$type<Record<string, { name: string; note: string | null }>>()
      .notNull()
      .default({}),
    /** Step id → text. */
    steps: jsonb().$type<Record<string, string>>().notNull().default({}),
  },
  (t) => [primaryKey({ columns: [t.recipeId, t.language] })],
);

/** Ingredient Group. `name` is null for the unnamed group of a simple Recipe. */
export const recipeIngredientGroups = pgTable(
  "recipe_ingredient_groups",
  {
    id: uuid().primaryKey().defaultRandom(),
    recipeId: uuid()
      .notNull()
      .references(() => recipes.id, { onDelete: "cascade" }),
    position: integer().notNull(),
    name: text(),
  },
  (t) => [index("recipe_ingredient_groups_recipe_id_idx").on(t.recipeId)],
);

/** Ingredient. `productId` is null when no Product was matched: then `name` is all we know. */
export const recipeIngredients = pgTable(
  "recipe_ingredients",
  {
    id: uuid().primaryKey().defaultRandom(),
    recipeId: uuid()
      .notNull()
      .references(() => recipes.id, { onDelete: "cascade" }),
    groupId: uuid()
      .notNull()
      .references(() => recipeIngredientGroups.id, { onDelete: "cascade" }),
    position: integer().notNull(),
    name: text().notNull(),
    productId: uuid().references(() => products.id, { onDelete: "set null" }),
    /** Quantity; both null for "to taste". `unit` is one of UNITS in @foodie/shared. */
    amount: real(),
    unit: text(),
    note: text(),
  },
  (t) => [
    index("recipe_ingredients_recipe_id_idx").on(t.recipeId),
    index("recipe_ingredients_product_id_idx").on(t.productId),
  ],
);

/** Step, with an optional Step Timer and the Ingredients it uses. */
export const recipeSteps = pgTable(
  "recipe_steps",
  {
    id: uuid().primaryKey().defaultRandom(),
    recipeId: uuid()
      .notNull()
      .references(() => recipes.id, { onDelete: "cascade" }),
    position: integer().notNull(),
    text: text().notNull(),
    timerSeconds: integer(),
    /** Ids of rows in `recipe_ingredients` of the same Recipe. */
    ingredientIds: uuid().array().notNull().default(sql`'{}'::uuid[]`),
  },
  (t) => [index("recipe_steps_recipe_id_idx").on(t.recipeId)],
);
