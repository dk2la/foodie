import type { Breadcrumb, Event } from "@sentry/react-native";

// What the app sends to Sentry (ADR 0018), mirroring the API's `scrubEvent`: no request bodies,
// headers or query strings, and no breadcrumb data, because any of them can carry Health Profile
// values. Only the opaque User id stays.

/** Drops request bodies, headers, cookies and query strings, and keeps only the User id. */
export function scrubEvent<E extends Event>(event: E): E {
  if (event.request) {
    delete event.request.data;
    delete event.request.headers;
    delete event.request.cookies;
    delete event.request.query_string;
    if (event.request.url) event.request.url = withoutQuery(event.request.url);
  }
  if (event.user) event.user = event.user.id === undefined ? {} : { id: event.user.id };
  if (event.breadcrumbs) {
    event.breadcrumbs = event.breadcrumbs
      .map(scrubBreadcrumb)
      .filter((crumb): crumb is Breadcrumb => crumb !== null);
  }
  return event;
}

/**
 * Drops console breadcrumbs (they may print any value); keeps only the method, status and path of
 * HTTP requests, and no data of any other breadcrumb.
 */
export function scrubBreadcrumb(crumb: Breadcrumb): Breadcrumb | null {
  if (crumb.category === "console") return null;
  const { data, ...rest } = crumb;
  const scrubbed: Breadcrumb = { ...rest };
  if (scrubbed.message) scrubbed.message = withoutQuery(scrubbed.message);
  if (crumb.type === "http" && data) {
    const kept: Record<string, unknown> = {};
    if (typeof data.url === "string") kept.url = withoutQuery(data.url);
    if (data.method !== undefined) kept.method = data.method;
    if (data.status_code !== undefined) kept.status_code = data.status_code;
    scrubbed.data = kept;
  }
  return scrubbed;
}

function withoutQuery(url: string): string {
  return url.replace(/[?#].*$/s, "");
}
