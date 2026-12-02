import { type Db, schema } from "@foodie/db";
import { eq, sql } from "drizzle-orm";

const { users } = schema;

/**
 * Deletes the User and everything they own (ADR 0015): the Households they are the only Member of,
 * then the User. Every table holding user data references `users` or `households` (directly or
 * through another owned table) with ON DELETE CASCADE, so Postgres removes the rest, sessions
 * included. `account.test.ts` fails when a table breaks that rule.
 */
export async function deleteAccount(db: Db, userId: string): Promise<void> {
  await db.transaction(async (tx) => {
    // Households shared with other Members stay theirs; v1 Households always have one Member.
    await tx.execute(sql`
      delete from households h
      where h.id in (select household_id from members where user_id = ${userId})
        and not exists (
          select 1 from members m where m.household_id = h.id and m.user_id <> ${userId}
        )
    `);
    await tx.delete(users).where(eq(users.id, userId));
  });
}
