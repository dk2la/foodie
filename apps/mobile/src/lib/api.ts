import type { AppType } from "@foodie/api";
import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";
import { hc } from "hono/client";
import { createAccountLinking } from "./account-linking";
import { apiUrlFrom } from "./api-url";
import { createGuestSession } from "./guest-session";

const SESSION_TOKEN_KEY = "session-token";
const apiUrl = apiUrlFrom(Constants.expoConfig?.extra);

export const session = createGuestSession({
  apiUrl,
  store: {
    get: () => SecureStore.getItemAsync(SESSION_TOKEN_KEY),
    set: (token) => SecureStore.setItemAsync(SESSION_TOKEN_KEY, token),
    clear: () => SecureStore.deleteItemAsync(SESSION_TOKEN_KEY),
  },
  fetch: (input, init) => fetch(input, init),
});

/** Typed API client; every call carries the device's session. */
export const api = hc<AppType>(apiUrl, { fetch: session.fetch });

/** Links Apple, Google or email to the current User (ADR 0013). */
export const accountLinking = createAccountLinking({
  apiUrl,
  session,
  fetch: (input, init) => fetch(input, init),
});
