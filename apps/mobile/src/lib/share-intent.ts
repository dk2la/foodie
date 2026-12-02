import { useRouter } from "expo-router";
import { useShareIntentContext } from "expo-share-intent";
import { useEffect } from "react";
import { linkFromText } from "./import-draft";

/** What another app shared to Foodie, as `expo-share-intent` hands it over (ADR 0053). */
export interface SharedContent {
  text?: string | null;
  webUrl: string | null;
}

export type SharedImportRoute =
  | { pathname: "/imports/new"; params: { shared: string } }
  | { pathname: "/imports/ai"; params: { text: string } };

/**
 * Where a share goes: a link (alone or inside the text) opens the Import screen, which starts
 * Site Import or, for a video link, AI Import; text without a link opens AI Import from text.
 * Null when nothing usable was shared (files are not imported).
 */
export function sharedImportRoute(shared: SharedContent): SharedImportRoute | null {
  if (shared.webUrl) return { pathname: "/imports/new", params: { shared: shared.webUrl } };
  const text = shared.text?.trim() ?? "";
  if (text === "") return null;
  if (linkFromText(text)) return { pathname: "/imports/new", params: { shared: text } };
  return { pathname: "/imports/ai", params: { text } };
}

/**
 * The iOS share extension opens the app with `foodie://dataUrl=<key>…`; the share itself comes
 * from the native module, so the router must not treat this link as a route.
 */
export function isShareIntentLink(path: string): boolean {
  return path.includes("dataUrl=");
}

/**
 * Opens Import for what another app shared: the share sheet extension (iOS) opens the app, the
 * native module hands the share over, and this pushes the matching Import screen once. Mounted
 * in the root layout, inside `ShareIntentProvider`.
 */
export function useShareIntentImport(): void {
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntentContext();
  const router = useRouter();
  useEffect(() => {
    if (!hasShareIntent) return;
    const route = sharedImportRoute(shareIntent);
    resetShareIntent();
    if (route) router.push(route);
  }, [hasShareIntent, shareIntent, resetShareIntent, router]);
}
