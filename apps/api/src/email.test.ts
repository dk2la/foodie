import { afterEach, describe, expect, it, vi } from "vitest";
import { emailCodeSender } from "./email.js";

afterEach(() => vi.restoreAllMocks());

describe("emailCodeSender", () => {
  it("sends the code through Resend with the configured key and sender", async () => {
    const fetch = vi.fn(async () => new Response("{}", { status: 200 }));
    const send = emailCodeSender(
      { RESEND_API_KEY: "re_test", EMAIL_FROM: "Foodie <hi@foodie.test>" },
      fetch,
    );

    await send("cook@example.com", "123456");

    expect(fetch).toHaveBeenCalledOnce();
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    expect(new Headers(init.headers).get("Authorization")).toBe("Bearer re_test");
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({ from: "Foodie <hi@foodie.test>", to: ["cook@example.com"] });
    expect(body.text).toContain("123456");
  });

  it("fails when the provider rejects the email", async () => {
    const fetch = vi.fn(async () => new Response("{}", { status: 422 }));
    const send = emailCodeSender(
      { RESEND_API_KEY: "re_test", EMAIL_FROM: "hi@foodie.test" },
      fetch,
    );

    await expect(send("cook@example.com", "123456")).rejects.toThrow("422");
  });

  it("without a key logs the code outside production instead of sending", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const fetch = vi.fn();

    await emailCodeSender({}, fetch)("cook@example.com", "123456");

    expect(fetch).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(expect.stringContaining("123456"));
  });

  it("without a key never logs the code in production", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    await emailCodeSender({ NODE_ENV: "production" })("cook@example.com", "123456");

    for (const call of [...log.mock.calls, ...warn.mock.calls]) {
      expect(String(call[0])).not.toContain("123456");
    }
  });
});
