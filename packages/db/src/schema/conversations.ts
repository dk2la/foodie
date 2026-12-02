import { index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./auth.js";

// Conversations with the Nutritionist are the User's personal data, not the Household's
// (ADR 0007): they may hold health details. Deleted with their User (ADR 0017).

/** A saved exchange with the Nutritionist. Its id comes from the app, so a new one needs no extra call. */
export const conversations = pgTable(
  "conversations",
  {
    id: uuid().primaryKey(),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    /** When the last message was added or the title changed: the list is sorted by it. */
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("conversations_user_id_updated_at_idx").on(t.userId, t.updatedAt)],
);

/** One message of a Conversation: the User's (`user`) or the Nutritionist's (`assistant`). */
export const conversationMessages = pgTable(
  "conversation_messages",
  {
    id: uuid().primaryKey().defaultRandom(),
    conversationId: uuid()
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    role: text({ enum: ["user", "assistant"] }).notNull(),
    text: text().notNull(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("conversation_messages_conversation_id_created_at_idx").on(t.conversationId, t.createdAt),
  ],
);
