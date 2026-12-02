import type { AppType } from "@foodie/api";
import { hc } from "hono/client";
import { unlockPro } from "./pro";
import { paywallOnProRequired } from "./pro-gate";
import { apiUrl, session } from "./session";

/**
 * Typed API client; every call carries the device's session. A Pro feature that answers
 * 403 `pro_required` shows the paywall and is retried once the User has Pro.
 */
export const api = hc<AppType>(apiUrl, { fetch: paywallOnProRequired(session.fetch, unlockPro) });
