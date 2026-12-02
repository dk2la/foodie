import { integer, pgTable, primaryKey, real, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./auth.js";
import { products } from "./products.js";

// Health Profile: the User's personal data, not the Household's (ADR 0007), and
// GDPR special-category data (ADR 0016). A row exists only while the User consents:
// it is created by giving consent and deleted, with everything below, on withdrawal.

export const healthProfiles = pgTable("health_profiles", {
  userId: text()
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  /** HEALTH_CONSENT_VERSION of the consent text the User agreed to. */
  consentVersion: text().notNull(),
  consentedAt: timestamp({ withTimezone: true }).notNull(),
  // Every field is optional: the User may skip any of them. Enum values are in @foodie/shared.
  sex: text(),
  age: integer(),
  heightCm: real(),
  weightKg: real(),
  activityLevel: text(),
  goal: text(),
  pace: text(),
  bodyFatPercent: real(),
  dietType: text(),
  /** Allergies and intolerances. */
  allergies: text().array().notNull().default([]),
  /** Red Flag conditions the User reported. */
  redFlags: text().array().notNull().default([]),
  updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
});

export const dislikedProducts = pgTable(
  "disliked_products",
  {
    userId: text()
      .notNull()
      .references(() => healthProfiles.userId, { onDelete: "cascade" }),
    productId: uuid()
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.userId, t.productId] })],
);
