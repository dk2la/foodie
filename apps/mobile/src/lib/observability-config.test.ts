import { describe, expect, it } from "vitest";
import { observabilityConfigFrom } from "./observability-config";

const extra = {
  sentryDsn: "https://key@o1.ingest.sentry.io/1",
  posthogKey: "phc_test",
  posthogHost: "https://eu.i.posthog.com",
};

describe("observabilityConfigFrom", () => {
  it("turns on Sentry and PostHog in a release build with keys", () => {
    expect(observabilityConfigFrom(extra, false)).toEqual({
      sentryDsn: "https://key@o1.ingest.sentry.io/1",
      posthog: { key: "phc_test", host: "https://eu.i.posthog.com" },
    });
  });

  it("keeps both off in development", () => {
    expect(observabilityConfigFrom(extra, true)).toEqual({
      sentryDsn: undefined,
      posthog: undefined,
    });
  });

  it("keeps both off when the build has no keys", () => {
    expect(observabilityConfigFrom(undefined, false)).toEqual({
      sentryDsn: undefined,
      posthog: undefined,
    });
    expect(observabilityConfigFrom({ sentryDsn: "", posthogKey: "" }, false)).toEqual({
      sentryDsn: undefined,
      posthog: undefined,
    });
  });

  it("uses the default PostHog host when none is set", () => {
    expect(observabilityConfigFrom({ posthogKey: "phc_test" }, false).posthog).toEqual({
      key: "phc_test",
      host: "https://us.i.posthog.com",
    });
  });
});
