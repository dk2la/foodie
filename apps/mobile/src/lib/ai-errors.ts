/**
 * The server refused an AI request before calling the model: the User reached a hidden
 * fair-use Quota (HTTP 429), or AI is off for now, e.g. the monthly AI Budget is spent
 * (HTTP 503). The app then explains instead of asking to try again right away.
 */
export class AiRefusedError extends Error {
  constructor(readonly reason: "quota" | "unavailable") {
    super(`The AI request was refused: ${reason}`);
  }
}

/** The refusal behind an AI route's HTTP status, or null when it was not one. */
export function aiRefusal(status: number): AiRefusedError | null {
  if (status === 429) return new AiRefusedError("quota");
  if (status === 503) return new AiRefusedError("unavailable");
  return null;
}

/** The message to show for a failed AI request: a refusal's own, or `fallback`. */
export function aiErrorMessageKey<K extends string>(error: unknown, fallback: K) {
  if (!(error instanceof AiRefusedError)) return fallback;
  return error.reason === "quota" ? ("ai.quotaReached" as const) : ("ai.unavailable" as const);
}
