import { describe, expect, it, vi } from "vitest";
import { createAnalytics } from "./analytics.js";

describe("createAnalytics", () => {
  it("sends the event for the User in production with a key", async () => {
    const capture = vi.fn(async () => {});
    const connect = vi.fn(() => capture);
    const analytics = createAnalytics(
      { NODE_ENV: "production", POSTHOG_KEY: "phc_test", POSTHOG_HOST: "https://eu.i.posthog.com" },
      connect,
    );

    await analytics.track("user-1", "app_opened", {});

    expect(connect).toHaveBeenCalledWith("phc_test", "https://eu.i.posthog.com");
    expect(capture).toHaveBeenCalledWith({
      distinctId: "user-1",
      event: "app_opened",
      properties: {},
    });
  });

  it("sends nothing without a key", async () => {
    const connect = vi.fn();
    await createAnalytics({ NODE_ENV: "production" }, connect).track("user-1", "app_opened", {});
    expect(connect).not.toHaveBeenCalled();
  });

  it("sends nothing outside production", async () => {
    const connect = vi.fn();
    await createAnalytics({ NODE_ENV: "test", POSTHOG_KEY: "phc_test" }, connect).track(
      "user-1",
      "app_opened",
      {},
    );
    expect(connect).not.toHaveBeenCalled();
  });

  it("never throws when PostHog fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const analytics = createAnalytics({ NODE_ENV: "production", POSTHOG_KEY: "phc_test" }, () =>
      vi.fn(async () => {
        throw new Error("offline");
      }),
    );

    await expect(analytics.track("user-1", "app_opened", {})).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
