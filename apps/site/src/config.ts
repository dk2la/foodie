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
] as const;
