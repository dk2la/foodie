import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { buildSite, renderPage } from "./build.ts";
import { APP, PAGES } from "./config.ts";

let out: string;
const html = (slug: string) => readFileSync(join(out, `${slug}.html`), "utf8");

beforeAll(() => {
  out = mkdtempSync(join(tmpdir(), "site-"));
  buildSite(out);
});

describe("buildSite", () => {
  it.each(PAGES.map((p) => p.slug))("%s has no unfilled placeholder", (slug) => {
    expect(html(slug)).not.toMatch(/{{|}}/);
  });

  it.each(PAGES.map((p) => p.slug))("%s links only to pages and files that exist", (slug) => {
    const links = [...html(slug).matchAll(/(?:href|src)="(\/[^"#?]*)/g)].map((m) => m[1] ?? "");
    for (const link of links) {
      const path = link === "/" ? "index.html" : link.slice(1);
      const exists = existsSync(join(out, path)) || existsSync(join(out, `${path}.html`));
      expect(exists, `${slug} → ${link}`).toBe(true);
    }
  });

  it("marks the legal pages as drafts", () => {
    for (const slug of ["privacy", "terms", "delete-account"]) {
      expect(html(slug)).toContain('class="draft"');
    }
  });

  it("keeps the .well-known folder for universal links without the placeholder file", () => {
    expect(existsSync(join(out, ".well-known"))).toBe(true);
    expect(existsSync(join(out, ".well-known", ".gitkeep"))).toBe(false);
  });

  it("covers health data and AI processing in the privacy policy", () => {
    const privacy = html("privacy");
    expect(privacy).toContain("special category");
    expect(privacy).toContain("explicit consent");
    expect(privacy).toContain("OpenRouter");
  });

  it("offers a deletion request that works without the app", () => {
    expect(html("delete-account")).toMatch(/href="mailto:[^"]+\?subject=/);
  });
});

describe("Recipe Links", () => {
  const TEAM_ID = "ABCDE12345";
  const FINGERPRINT = Array.from({ length: 32 }, (_, i) => (i + 16).toString(16)).join(":");
  let linked: string;
  const read = (path: string) => readFileSync(join(linked, path), "utf8");

  beforeAll(() => {
    linked = mkdtempSync(join(tmpdir(), "site-links-"));
    buildSite(linked, {
      API_URL: "https://api.example.com/",
      APPLE_TEAM_ID: TEAM_ID,
      ANDROID_CERT_SHA256: ` ${FINGERPRINT.toLowerCase()} `,
    });
  });

  it("serves the iOS association for /r/* to the app's bundle id", () => {
    expect(JSON.parse(read(".well-known/apple-app-site-association"))).toEqual({
      applinks: {
        details: [
          {
            appIDs: [`${TEAM_ID}.${APP.iosBundleId}`],
            components: [{ "/": "/r/*", comment: "Recipe Links" }],
          },
        ],
      },
    });
    expect(read("_headers")).toMatch(
      /\/\.well-known\/apple-app-site-association\n\s+Content-Type: application\/json/,
    );
  });

  it("serves the Android asset links for the app's package and certificates", () => {
    expect(JSON.parse(read(".well-known/assetlinks.json"))).toEqual([
      {
        relation: ["delegate_permission/common.handle_all_urls"],
        target: {
          namespace: "android_app",
          package_name: APP.androidPackage,
          sha256_cert_fingerprints: [FINGERPRINT.toUpperCase()],
        },
      },
    ]);
  });

  it("leaves the association files out until the owner sets the ids", () => {
    expect(existsSync(join(out, ".well-known", "apple-app-site-association"))).toBe(false);
    expect(existsSync(join(out, ".well-known", "assetlinks.json"))).toBe(false);
    expect(readFileSync(join(out, "_headers"), "utf8")).not.toMatch(/{{|}}/);
  });

  it("fails the build on a malformed id instead of publishing a broken file", () => {
    const dir = mkdtempSync(join(tmpdir(), "site-bad-"));
    expect(() => buildSite(dir, { APPLE_TEAM_ID: "team" })).toThrow(/APPLE_TEAM_ID/);
    expect(() => buildSite(dir, { ANDROID_CERT_SHA256: "AB:CD" })).toThrow(/ANDROID_CERT_SHA256/);
    expect(() => buildSite(dir, { API_URL: "api.example.com" })).toThrow(/API_URL/);
  });

  it("uses the bundle id and package of the mobile app", () => {
    const config = readFileSync(
      fileURLToPath(new URL("../../mobile/app.config.ts", import.meta.url)),
      "utf8",
    );
    expect(config).toContain(`bundleIdentifier: "${APP.iosBundleId}"`);
    expect(config).toContain(`package: "${APP.androidPackage}"`);
    expect(APP.playStoreUrl).toContain(`id=${APP.androidPackage}`);
  });

  it("shows every /r/<id> as the fallback page with store links, titled from the API", () => {
    expect(read("_redirects")).toMatch(/^\/r\/\*\s+\/r\s+200$/m);
    const page = read("r.html");
    expect(page).toContain('data-api-url="https://api.example.com"');
    expect(page).toContain(`href="${APP.appStoreUrl}"`);
    expect(page).toContain(`href="${APP.playStoreUrl}"`);
    expect(page).toContain('src="/recipe-link.js"');
    expect(read("_headers")).toContain("connect-src 'self' https://api.example.com;");
  });
});

describe("renderPage", () => {
  it("fails on an unknown placeholder", () => {
    const page = PAGES[0];
    expect(() => renderPage(page, "{{nope}}")).toThrow("Unknown placeholder {{nope}}");
  });
});
