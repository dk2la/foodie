import { linkFromText } from "./import-draft";

/** The longest text AI Import accepts (the AI Import screen's limit). */
export const MAX_SHARED_TEXT = 20_000;

/** What another app shared to Foodie App: the text and the link found in it, if any. */
export type SharedContent = { text?: string | null; webUrl?: string | null };

export type SharedImportRoute =
  | { pathname: "/imports/new"; params: { shared: string } }
  | { pathname: "/imports/ai"; params: { text: string } };

/**
 * Where a share from another app (the Android share sheet or the iOS share extension) goes:
 * a link opens Import, which starts it at once (Site Import, or AI Import for a video link); text
 * without a link opens AI Import from text, prefilled. Nothing usable shared: null.
 */
export function importRouteForShare(shared: SharedContent): SharedImportRoute | null {
  const text = (shared.text ?? "").trim();
  const link = linkFromText(text) ?? (shared.webUrl ? linkFromText(shared.webUrl) : null);
  if (link) return { pathname: "/imports/new", params: { shared: link } };
  if (text === "") return null;
  return { pathname: "/imports/ai", params: { text: text.slice(0, MAX_SHARED_TEXT) } };
}

/**
 * The iOS share extension opens the app with `foodie://dataUrl=<key>…` (ADR 0057); the share
 * itself comes from the native module, so the router must not treat this link as a route.
 */
export function isShareIntentLink(path: string): boolean {
  return path.includes("dataUrl=");
}
