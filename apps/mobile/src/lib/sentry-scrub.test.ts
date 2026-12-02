import type { ErrorEvent } from "@sentry/react-native";
import { describe, expect, it } from "vitest";
import { scrubBreadcrumb, scrubEvent } from "./sentry-scrub";

describe("scrubEvent", () => {
  it("drops request bodies, headers, cookies and query strings, keeping only the User id", () => {
    const event: ErrorEvent = {
      type: undefined,
      request: {
        url: "https://api.foodie.app/health-profile?weightKg=80#top",
        method: "PUT",
        data: { weightKg: 80 },
        headers: { authorization: "Bearer x" },
        cookies: { session: "x" },
        query_string: "weightKg=80",
      },
      user: { id: "u1", email: "a@b.c", ip_address: "1.2.3.4" },
    };

    expect(scrubEvent(event)).toEqual({
      type: undefined,
      request: { url: "https://api.foodie.app/health-profile", method: "PUT" },
      user: { id: "u1" },
    });
  });

  it("scrubs the breadcrumbs the event carries", () => {
    const event: ErrorEvent = {
      type: undefined,
      breadcrumbs: [
        { category: "console", message: "weight 80" },
        { category: "ui.tap", message: "Save", data: { label: "80 kg" } },
      ],
    };

    expect(scrubEvent(event).breadcrumbs).toEqual([{ category: "ui.tap", message: "Save" }]);
  });
});

describe("scrubBreadcrumb", () => {
  it("drops console breadcrumbs, which may print any value", () => {
    expect(scrubBreadcrumb({ category: "console", message: "{ weightKg: 80 }" })).toBeNull();
  });

  it("keeps an HTTP request's method, status and path, without its query or bodies", () => {
    expect(
      scrubBreadcrumb({
        type: "http",
        category: "fetch",
        data: {
          url: "https://api.foodie.app/health-profile?weightKg=80",
          method: "PUT",
          status_code: 200,
          request_body: '{"weightKg":80}',
          response_body_size: 120,
        },
      }),
    ).toEqual({
      type: "http",
      category: "fetch",
      data: { url: "https://api.foodie.app/health-profile", method: "PUT", status_code: 200 },
    });
  });

  it("drops the data of any other breadcrumb and the query from navigation", () => {
    expect(
      scrubBreadcrumb({
        category: "navigation",
        message: "/plan?weight=80",
        data: { from: "/a?x=1", to: "/b?y=2" },
      }),
    ).toEqual({ category: "navigation", message: "/plan" });
  });
});
