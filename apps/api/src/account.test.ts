import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { createTestApi, testDatabaseUrl } from "./test/harness.js";

const api = createTestApi();

/**
 * Tables that hold no User or Household data, so account deletion leaves them alone.
 * Every other table must be owned (see below). A new table that holds shared data goes here;
 * one that holds user data references `users` or `households` with ON DELETE CASCADE instead.
 */
const SHARED_TABLES = [
  "products",
  "product_names",
  "verifications",
  // Catalog Recipes are rows of `recipes` without a Household; their translations are shared.
  "recipe_translations",
  // AI spending per day and task, with no User in it, so the AI Budget survives deletion (ADR 0029).
  "ai_spend_days",
  // Used Trial Imports under a hash of a sign-in, with no User in it (ADR 0068).
  "used_trial_imports",
  // Hit counters under a hash of an email or IP address, pruned after a day (ADR 0069).
  "rate_limits",
];

type ForeignKey = { child: string; parent: string; column: string; cascade: boolean };

async function foreignKeys(): Promise<ForeignKey[]> {
  const rows = await api.db.execute<{
    child: string;
    parent: string;
    column: string;
    on_delete: string;
  }>(sql`
    select c.conrelid::regclass::text as child, c.confrelid::regclass::text as parent,
      a.attname as column, c.confdeltype as on_delete
    from pg_constraint c
    join pg_namespace n on n.oid = c.connamespace
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and n.nspname = 'public'
  `);
  return rows.map((r) => ({ ...r, cascade: r.on_delete === "c" }));
}

async function publicTables(): Promise<string[]> {
  const rows = await api.db.execute<{ name: string }>(
    sql`select tablename as name from pg_tables where schemaname = 'public'`,
  );
  return rows.map((r) => r.name);
}

async function me(token: string) {
  const res = await api.clientFor(token).me.$get();
  expect(res.status).toBe(200);
  return res.json();
}

describe.skipIf(!testDatabaseUrl)("Account deletion (real Postgres)", () => {
  it("deletes the User and their Household and ends the session", async () => {
    const token = await api.signInAsGuest();
    await me(token);

    const res = await api.clientFor(token).me.$delete();

    expect(res.status).toBe(200);
    expect((await api.clientFor(token).me.$get()).status).toBe(401);
  });

  it("leaves other Users alone", async () => {
    const other = await api.signInAsGuest();
    const before = await me(other);

    await api.clientFor(await api.signInAsGuest()).me.$delete();

    expect(await me(other)).toEqual(before);
  });

  it("deletes the User's RevenueCat subscriber", async () => {
    const token = await api.signInAsGuest();
    const { user } = await me(token);
    api.revenueCatSubscribers.set(user.id, null);

    expect((await api.clientFor(token).me.$delete()).status).toBe(200);

    expect(api.revenueCatSubscribers.has(user.id)).toBe(false);
    expect(api.revenueCat.deleted).toContain(user.id);
  });

  it("keeps the account when RevenueCat can't be reached, so deletion can be retried", async () => {
    const token = await api.signInAsGuest();
    const before = await me(token);
    api.revenueCat.failWith = new Error("RevenueCat is down");
    try {
      expect((await api.clientFor(token).me.$delete()).status).toBe(500);
      expect(await me(token)).toEqual(before);
    } finally {
      api.revenueCat.failWith = null;
    }

    expect((await api.clientFor(token).me.$delete()).status).toBe(200);
    expect(await api.userExists(before.user.id)).toBe(false);
    expect(api.revenueCat.deleted).toContain(before.user.id);
  });

  it("requires a session", async () => {
    expect((await api.client.me.$delete()).status).toBe(401);
  });

  it("leaves no row that references the deleted User or Household in any table", async () => {
    const token = await api.signInAsGuest();
    const { user, household } = await me(token);
    const deletedIds: Record<string, string> = { users: user.id, households: household.id };
    const references = (await foreignKeys()).filter((fk) => fk.parent in deletedIds);

    const count = async () => {
      const counts: Record<string, number> = {};
      for (const { child, column, parent } of references) {
        const [row] = await api.db.execute<{ n: number }>(
          sql`select count(*)::int as n from ${sql.identifier(child)}
              where ${sql.identifier(column)} = ${deletedIds[parent]}`,
        );
        counts[`${child}.${column}`] = row?.n ?? 0;
      }
      return counts;
    };

    // The check must see the Guest's rows before deletion, or it proves nothing.
    expect((await count())["members.user_id"]).toBe(1);
    expect((await count())["sessions.user_id"]).toBeGreaterThan(0);

    await api.clientFor(token).me.$delete();

    const after = await count();
    expect(Object.entries(after).filter(([, n]) => n > 0)).toEqual([]);
    for (const [table, id] of Object.entries(deletedIds)) {
      const [row] = await api.db.execute<{ n: number }>(
        sql`select count(*)::int as n from ${sql.identifier(table)} where id = ${id}`,
      );
      expect(row?.n, table).toBe(0);
    }
  });

  it("every table holding user data is deleted with its User or Household (ON DELETE CASCADE)", async () => {
    const fks = await foreignKeys();
    const owned = new Set(["users", "households"]);
    // A table is owned when a cascading foreign key leads from it to an owned table.
    let grew = true;
    while (grew) {
      grew = false;
      for (const fk of fks) {
        if (fk.cascade && owned.has(fk.parent) && !owned.has(fk.child)) {
          owned.add(fk.child);
          grew = true;
        }
      }
    }

    const tables = await publicTables();
    const unowned = tables.filter((t) => !owned.has(t) && !SHARED_TABLES.includes(t));
    expect(
      unowned,
      "Tables neither deleted with their User/Household nor listed in SHARED_TABLES",
    ).toEqual([]);

    // A non-cascading key to a User or Household would block deletion or leave orphaned rows.
    const blocking = fks.filter((fk) => ["users", "households"].includes(fk.parent) && !fk.cascade);
    expect(blocking.map((fk) => `${fk.child}.${fk.column}`)).toEqual([]);
  });
});
