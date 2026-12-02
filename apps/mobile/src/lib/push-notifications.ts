// Remote push notifications (ADR 0056): what a tapped push may open. Pushes carry the app route
// in `data.url`; only routes the API sends are followed, so a stray payload opens nothing.

const DRAFT_ROUTE =
  /^\/imports\/drafts\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PLAIN_ROUTES = new Set(["/recipes"]);

/** The app route a tapped notification opens, or null for none (e.g. a Step Timer's). */
export function routeFromNotification(data: unknown): string | null {
  if (typeof data !== "object" || data === null) return null;
  const url = (data as { url?: unknown }).url;
  if (typeof url !== "string") return null;
  return DRAFT_ROUTE.test(url) || PLAIN_ROUTES.has(url) ? url : null;
}

/** Android channel for import pushes; the API sends to the same id (`IMPORTS_CHANNEL`). */
export const IMPORTS_CHANNEL = "imports";
