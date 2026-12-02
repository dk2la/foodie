import { pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";
import { users } from "./auth.js";

// ADR 0008: features check an entitlement (today only `pro`), kept in sync by RevenueCat webhooks.
// The RevenueCat app user id is our User id, so an entitlement belongs to the User, not the Household.

export const entitlements = pgTable(
  "entitlements",
  {
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** RevenueCat entitlement identifier, e.g. `pro`. */
    entitlement: text("entitlement").notNull(),
    /** Access ends at this moment; null means it never expires. Revoking sets it to the revoke time. */
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    /** Time of the RevenueCat event that set this state; older events are ignored. */
    lastEventAt: timestamp("last_event_at", { withTimezone: true }).notNull(),
    /** Id of that event, to trace the state back to the RevenueCat dashboard. */
    lastEventId: text("last_event_id").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.entitlement] })],
);
