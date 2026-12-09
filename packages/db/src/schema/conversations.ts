import { PROPOSAL_KINDS, PROPOSAL_STATUSES, type Proposal, type SafetyNote } from "@foodie/shared";
import { index, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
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
    /** The Nutritionist's text broke a safe limit: checked by code once the reply is done. */
    safetyNote: jsonb().$type<SafetyNote>(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("conversation_messages_conversation_id_created_at_idx").on(t.conversationId, t.createdAt),
  ],
);

/**
 * A Proposal the Nutritionist made in a message (ADR 0061): `content` is what the change is,
 * `result` what confirming it made. Nothing outside this row changes until the User confirms.
 */
export const proposals = pgTable(
  "proposals",
  {
    /** Picked by the API while the reply streams, before the message is saved. */
    id: uuid().primaryKey(),
    conversationId: uuid()
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    messageId: uuid()
      .notNull()
      .references(() => conversationMessages.id, { onDelete: "cascade" }),
    kind: text({ enum: PROPOSAL_KINDS }).notNull(),
    status: text({ enum: PROPOSAL_STATUSES }).notNull().default("pending"),
    content: jsonb().$type<Proposal["content"]>().notNull(),
    result: jsonb().$type<Proposal["result"]>(),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp({ withTimezone: true }),
  },
  (t) => [index("proposals_message_id_idx").on(t.messageId)],
);
