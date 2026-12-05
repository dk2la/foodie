/**
 * Every value the pages share. Pages use them as `{{name}}`; the build fails on an unknown one.
 *
 * TODO(owner): the app name is not final (#78), and the contact email and legal entity
 * must be real before the site is linked from a store listing.
 */
export const SITE = {
  appName: "Foodie",
  /** Who runs the app and answers for the data (the GDPR controller). */
  operator: "[Operator name and address]",
  contactEmail: "support@example.com",
  /** Date the legal texts were last changed. */
  lastUpdated: "2026-12-02",
} as const;

/** Pages, in navigation order. Each body lives in `pages/<slug>.html`; `index` is the home page. */
export const PAGES = [
  { slug: "index", title: "Home", nav: false, draft: false },
  { slug: "privacy", title: "Privacy Policy", nav: true, draft: true },
  { slug: "terms", title: "Terms of Use", nav: true, draft: true },
  { slug: "support", title: "Support", nav: true, draft: false },
  { slug: "delete-account", title: "Delete your account", nav: true, draft: true },
  // A Recipe Link opened without the app; `_redirects` serves it for every `/r/<id>`.
  { slug: "r", title: "Recipe", nav: false, draft: false },
] as const;

/**
 * The mobile app, for Recipe Links (ADR 0033). The ids must equal `ios.bundleIdentifier` and
 * `android.package` in `apps/mobile/app.config.ts` (a test checks it).
 *
 * TODO(owner): the ids are placeholders until the final name (#78); the App Store URL needs
 * the app's id from App Store Connect (`https://apps.apple.com/app/id<number>`).
 */
export const APP = {
  iosBundleId: "com.dk2la.foodie",
  androidPackage: "com.dk2la.foodie",
  appStoreUrl: "https://www.apple.com/app-store/",
  playStoreUrl: "https://play.google.com/store/apps/details?id=com.dk2la.foodie",
} as const;

/** A Recipe Link is `<site>/r/<Catalog Recipe id>`; the app opens it as that recipe's card. */
export const RECIPE_LINK_PATH = "/r/";
