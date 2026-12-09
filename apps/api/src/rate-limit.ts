import { createHash } from "node:crypto";
import { type Db, schema } from "@foodie/db";
import { lt, sql } from "drizzle-orm";

const { rateLimits } = schema;

/** Rows whose window started longer ago than this are deleted. */
const PRUNE_AFTER_SECONDS = 24 * 60 * 60;

/**
 * Counts a hit on `key` in a fixed window and tells whether it is within `limit`. The key is
 * stored hashed, so emails and IP addresses are not kept. One statement, so concurrent hits
 * count exactly.
 */
export async function withinRateLimit(
  db: Db,
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<boolean> {
  const hashed = createHash("sha256").update(key).digest("hex");
  const expired = sql`${rateLimits.windowStart} < now() - make_interval(secs => ${windowSeconds})`;
  const [row] = await db
    .insert(rateLimits)
    .values({ key: hashed, windowStart: sql`now()`, count: 1 })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`case when ${expired} then 1 else ${rateLimits.count} + 1 end`,
        windowStart: sql`case when ${expired} then now() else ${rateLimits.windowStart} end`,
      },
    })
    .returning({ count: rateLimits.count });
  await db
    .delete(rateLimits)
    .where(lt(rateLimits.windowStart, sql`now() - make_interval(secs => ${PRUNE_AFTER_SECONDS})`));
  return (row?.count ?? 0) <= limit;
}
