/** Reads the API base URL that `app.config.ts` puts into `extra` at build time. */
export function apiUrlFrom(extra: Record<string, unknown> | undefined): string {
  const apiUrl = extra?.apiUrl;
  if (typeof apiUrl !== "string" || apiUrl === "") {
    throw new Error("Build config has no `extra.apiUrl`; set EXPO_PUBLIC_API_URL");
  }
  return apiUrl.replace(/\/+$/, "");
}
