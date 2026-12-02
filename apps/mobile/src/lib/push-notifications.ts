// Remote push notifications (ADR 0057) and Meal Plan reminders: what a tapped one may open. Pushes carry the app route
// in `data.url`; only routes the API sends are followed, so a stray payload opens nothing.

const DRAFT_ROUTE =
  /^\/imports\/drafts\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Meal Plan reminders open the Meal Plan or the Shopping List (ADR 0060). */
export const PLAN_ROUTE = "/plan";
export const SHOPPING_ROUTE = "/shopping";
const PLAIN_ROUTES = new Set(["/recipes", PLAN_ROUTE, SHOPPING_ROUTE]);

/** The app route a tapped notification opens, or null for none (e.g. a Step Timer's). */
export function routeFromNotification(data: unknown): string | null {
  if (typeof data !== "object" || data === null) return null;
  const url = (data as { url?: unknown }).url;
  if (typeof url !== "string") return null;
  return DRAFT_ROUTE.test(url) || PLAIN_ROUTES.has(url) ? url : null;
}

/** Android channel for import pushes; the API sends to the same id (`IMPORTS_CHANNEL`). */
export const IMPORTS_CHANNEL = "imports";
