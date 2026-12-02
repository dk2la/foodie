import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";
import { apiUrlFrom } from "./api-url";
import { createGuestSession } from "./guest-session";

const SESSION_TOKEN_KEY = "session-token";

export const apiUrl = apiUrlFrom(Constants.expoConfig?.extra);

/** The device's session with the API; its `fetch` sends the session token. */
export const session = createGuestSession({
  apiUrl,
  store: {
    get: () => SecureStore.getItemAsync(SESSION_TOKEN_KEY),
    set: (token) => SecureStore.setItemAsync(SESSION_TOKEN_KEY, token),
    clear: () => SecureStore.deleteItemAsync(SESSION_TOKEN_KEY),
  },
  fetch: (input, init) => fetch(input, init),
});
