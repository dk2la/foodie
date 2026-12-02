/**
 * The server refused an AI request before calling the model: the User reached a hidden
 * fair-use Quota (HTTP 429). The app then asks to try again later instead of "try again".
 */
export class AiRefusedError extends Error {
  constructor(readonly reason: "quota") {
    super(`The AI request was refused: ${reason}`);
  }
}

/** The refusal behind an AI route's HTTP status, or null when it was not one. */
export function aiRefusal(status: number): AiRefusedError | null {
  return status === 429 ? new AiRefusedError("quota") : null;
}

/** The message to show for a failed AI request: a refusal's own, or `fallback`. */
export function aiErrorMessageKey<K extends string>(error: unknown, fallback: K) {
  if (error instanceof AiRefusedError) return "ai.quotaReached" as const;
  return fallback;
}
