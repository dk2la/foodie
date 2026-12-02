/** Delivers a one-time sign-in code to an email address. */
export type SendEmailCode = (email: string, code: string) => Promise<void>;

type Fetch = typeof fetch;

/**
 * Sends sign-in codes through Resend (https://resend.com) when `RESEND_API_KEY` and `EMAIL_FROM`
 * are set. Without them no email goes out: outside production the code is logged so email
 * linking can be tried locally; in production a warning is logged instead (never the code).
 */
export function emailCodeSender(
  env: Record<string, string | undefined>,
  fetchImpl: Fetch = fetch,
): SendEmailCode {
  const apiKey = env.RESEND_API_KEY;
  const from = env.EMAIL_FROM;
  if (!apiKey || !from) {
    const production = env.NODE_ENV === "production";
    return async (email, code) => {
      if (production)
        console.warn("RESEND_API_KEY or EMAIL_FROM is not set: sign-in code not sent");
      else console.log(`Sign-in code for ${email}: ${code} (no email provider configured)`);
    };
  }

  return async (email, code) => {
    const res = await fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from,
        to: [email],
        subject: `Your Foodie code: ${code}`,
        text: `Your Foodie sign-in code is ${code}. It expires in 5 minutes.\n\nIf you did not ask for it, ignore this email.`,
      }),
    });
    if (!res.ok) throw new Error(`Sending the sign-in email failed with HTTP ${res.status}`);
  };
}
