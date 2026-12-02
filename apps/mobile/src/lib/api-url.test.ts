import { describe, expect, it } from "vitest";
import { apiUrlFrom } from "./api-url";

describe("apiUrlFrom", () => {
  it("returns the API URL from the build config extra", () => {
    expect(apiUrlFrom({ apiUrl: "https://api.example.com" })).toBe("https://api.example.com");
  });

  it("drops a trailing slash", () => {
    expect(apiUrlFrom({ apiUrl: "https://api.example.com/" })).toBe("https://api.example.com");
  });

  it("throws when the build config has no API URL", () => {
    expect(() => apiUrlFrom(undefined)).toThrow(/apiUrl/);
    expect(() => apiUrlFrom({ apiUrl: "" })).toThrow(/apiUrl/);
    expect(() => apiUrlFrom({ apiUrl: 42 })).toThrow(/apiUrl/);
  });
});
