import { describe, expect, it } from "vitest";
import { AiRefusedError, aiErrorMessageKey, aiRefusal } from "./ai-errors";

describe("aiRefusal", () => {
  it("is a Quota refusal for 429", () => {
    expect(aiRefusal(429)).toMatchObject({ reason: "quota" });
  });

  it("is null for other failures", () => {
    expect(aiRefusal(502)).toBeNull();
    expect(aiRefusal(500)).toBeNull();
  });
});

describe("aiErrorMessageKey", () => {
  it("asks to try again later after a Quota refusal", () => {
    expect(aiErrorMessageKey(new AiRefusedError("quota"), "recipes.translateFailed")).toBe(
      "ai.quotaReached",
    );
  });

  it("falls back for any other error", () => {
    expect(aiErrorMessageKey(new Error("HTTP 502"), "recipes.translateFailed")).toBe(
      "recipes.translateFailed",
    );
  });
});
