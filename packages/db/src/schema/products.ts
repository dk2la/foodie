import { ALLERGIES, DIET_TYPES, STORE_SECTIONS } from "@foodie/shared";
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  index,
  integer,
  pgTable,
  real,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });

/** Product: a food from the reference database. Nutrition is per 100 g. */
export const products = pgTable(
  "products",
  {
    id: uuid().primaryKey().defaultRandom(),
    /** USDA FoodData Central id; the import upserts by it. */
    fdcId: integer().unique("products_fdc_id_unique"),
    name: text().notNull(),
    /** Where the Product comes from: "foundation" or "sr_legacy" (USDA datasets). */
    source: text().notNull(),
    caloriesPer100g: real("calories_per_100g").notNull(),
    proteinPer100g: real("protein_per_100g").notNull(),
    fatPer100g: real("fat_per_100g").notNull(),
    carbsPer100g: real("carbs_per_100g").notNull(),
    /** Weight of one piece in grams; null for Products not counted in pieces. */
    pieceWeightG: real("piece_weight_g"),
    /** Grams per millilitre; null when unknown. */
    densityGPerMl: real("density_g_per_ml"),
    storeSection: text({ enum: STORE_SECTIONS }).notNull().default("other"),
    /** Whether the Product is a Pantry Staple by default. */
    pantryStaple: boolean().notNull().default(false),
    /**
     * The strictest diet the Product fits, and the allergens it contains or may contain,
     * derived from USDA by rules (ADR 0035). Null until the import has derived them: the diet
     * and allergen filters treat such a Product as unknown.
     */
    diet: text({ enum: DIET_TYPES }),
    allergens: text({ enum: ALLERGIES }).array(),
    searchVector: tsvector().generatedAlwaysAs(sql`to_tsvector('english', name)`),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("products_search_vector_idx").using("gin", t.searchVector),
    index("products_name_trgm_idx").using("gin", t.name.op("gin_trgm_ops")),
    check(
      "products_store_section_check",
      sql`${t.storeSection} in (${sql.join(
        STORE_SECTIONS.map((s) => sql.raw(`'${s}'`)),
        sql`, `,
      )})`,
    ),
    check(
      "products_diet_check",
      sql`${t.diet} in (${sql.join(
        DIET_TYPES.map((d) => sql.raw(`'${d}'`)),
        sql`, `,
      )})`,
    ),
    check(
      "products_allergens_check",
      sql`${t.allergens} <@ array[${sql.join(
        ALLERGIES.map((a) => sql.raw(`'${a}'`)),
        sql`, `,
      )}]::text[]`,
    ),
  ],
);
