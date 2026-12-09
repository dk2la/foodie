import { describe, expect, it } from "vitest";
import { DELETION_CODES_PER_EMAIL, DELETION_REQUESTS_PER_IP } from "./account-deletion.js";
import { createTestApi, testDatabaseUrl } from "./test/harness.js";

// Deleting an account on the website with an email code (ADR 0069): the same deleteAccount as
// the app, reached through the email one-time-code sign-in.

const api = createTestApi();

const run = Date.now();
let made = 0;
const newEmail = () => `site-delete${++made}-${run}@example.com`;
/** A distinct viewer address per test, as CloudFront sends it. */
let ips = 0;
const newIp = () => `10.${run % 256}.${Math.floor(++ips / 256)}.${ips % 256}:443`;

function post(path: string, body: unknown, ip: string) {
  return api.app.request(`/account-deletion/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "cloudfront-viewer-address": ip },
    body: JSON.stringify(body),
  });
}

async function userWithEmail(email: string) {
  const token = await api.signInAsGuest();
  await api.authPost("/email-otp/request-email-change", { token, body: { newEmail: email } });
  const otp = api.lastEmailCode(email);
  const res = await api.authPost("/email-otp/change-email", {
    token,
    body: { newEmail: email, otp },
  });
  expect(res.status).toBe(200);
  const me = await (await api.clientFor(token).me.$get()).json();
  return { token, userId: me.user.id };
}

describe.skipIf(!testDatabaseUrl)("Account deletion on the website (real Postgres)", () => {
  it("deletes the account after the emailed code, as the app does", async () => {
    const email = newEmail();
    const ip = newIp();
    const { userId } = await userWithEmail(email);
    api.revenueCatSubscribers.set(userId, null);

    expect((await post("code", { email }, ip)).status).toBe(200);
    const code = api.lastEmailCode(email);
    const res = await post("confirm", { email, code }, ip);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ deleted: true });
    expect(await api.userExists(userId)).toBe(false);
    expect(api.revenueCat.deleted).toContain(userId);
  });

  it("accepts the email in any case", async () => {
    const email = newEmail();
    const ip = newIp();
    const { userId } = await userWithEmail(email);

    await post("code", { email: ` ${email.toUpperCase()} ` }, ip);
    const res = await post(
      "confirm",
      { email: email.toUpperCase(), code: api.lastEmailCode(email) },
      ip,
    );

    expect(res.status).toBe(200);
    expect(await api.userExists(userId)).toBe(false);
  });

  it("keeps the account on a wrong code", async () => {
    const email = newEmail();
    const ip = newIp();
    const { userId } = await userWithEmail(email);
    await post("code", { email }, ip);
    const code = api.lastEmailCode(email);

    const res = await post("confirm", { email, code: code === "000000" ? "111111" : "000000" }, ip);

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid_code" });
    expect(await api.userExists(userId)).toBe(true);
  });

  it("answers the same for an email no account has linked, and sends nothing", async () => {
    const email = newEmail();

    const res = await post("code", { email }, newIp());

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sent: true });
    expect(api.emailCodeSent(email)).toBe(false);
  });

  it("limits code requests per email", async () => {
    const email = newEmail();
    await userWithEmail(email);
    for (let i = 0; i < DELETION_CODES_PER_EMAIL; i++) {
      expect((await post("code", { email }, newIp())).status).toBe(200);
    }

    const res = await post("code", { email }, newIp());

    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: "too_many_requests" });
  });

  it("limits requests per IP address", async () => {
    const ip = newIp();
    for (let i = 0; i < DELETION_REQUESTS_PER_IP; i++) {
      expect((await post("code", { email: newEmail() }, ip)).status).toBe(200);
    }

    expect((await post("code", { email: newEmail() }, ip)).status).toBe(429);
    expect((await post("confirm", { email: newEmail(), code: "123456" }, ip)).status).toBe(429);
  });

  it("rejects a body that is not an email", async () => {
    expect((await post("code", { email: "nope" }, newIp())).status).toBe(400);
  });

  it("answers the website's preflight", async () => {
    const res = await api.app.request("/account-deletion/code", {
      method: "OPTIONS",
      headers: {
        origin: "https://foodie.example",
        "access-control-request-method": "POST",
        "access-control-request-headers": "content-type",
      },
    });

    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
  });
});
