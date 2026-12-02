import { type Db, schema } from "@foodie/db";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { anonymous, bearer } from "better-auth/plugins";
import { ensureHousehold } from "./households.js";

const DAY_SECONDS = 24 * 60 * 60;

export type AuthConfig = {
  db: Db;
  /** BETTER_AUTH_SECRET: signs session tokens. */
  secret: string;
  /** Public URL of the API; inferred from requests when absent. */
  baseURL?: string | undefined;
};

/**
 * Better Auth inside the API (ADR 0003). The app starts as a Guest via `POST /api/auth/sign-in/anonymous`
 * and sends the returned `set-auth-token` as `Authorization: Bearer <token>` on every call.
 */
export function createAuth({ db, secret, baseURL }: AuthConfig) {
  return betterAuth({
    secret,
    baseURL,
    basePath: "/api/auth",
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        user: schema.users,
        session: schema.sessions,
        account: schema.accounts,
        verification: schema.verifications,
      },
    }),
    // A Guest has nothing but the session to get back in, so keep it alive while the app is used.
    session: { expiresIn: 365 * DAY_SECONDS, updateAge: DAY_SECONDS },
    plugins: [
      anonymous({
        generateName: () => "Guest",
        schema: { user: { fields: { isAnonymous: "isGuest" } } },
      }),
      bearer(),
    ],
    databaseHooks: {
      user: {
        create: {
          after: async (user) => {
            await ensureHousehold(db, user.id);
          },
        },
      },
    },
    telemetry: { enabled: false },
  });
}

export type Auth = ReturnType<typeof createAuth>;
