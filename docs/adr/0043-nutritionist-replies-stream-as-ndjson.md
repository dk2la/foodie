# Nutritionist replies stream as NDJSON over one POST

A message to the Nutritionist is `POST /conversations/:id/messages { text }`. Refusals answer before anything streams, with the usual statuses (403 `pro_required`, 429 `quota_exceeded`, 503 `ai_unavailable`, 404). Otherwise the answer is 200 `application/x-ndjson`: one `NutritionistEvent` per line, `delta` with the next piece of text, then `done` with the saved reply, or `error` when the model fails midway. The event type and the line reader live in `@foodie/shared`, so the API and the app agree on them. The app reads the body with `expo/fetch`, whose response body is a `ReadableStream` in React Native (the built-in `fetch` there cannot stream); the typed Hono client is not used for this one call.

The AI gateway gains `streamText({ userId, task, system, messages, tools })`: it checks the AI Budget and Quotas, starts the model and returns the reply as text deltas, then logs the request once the reply ends, fails or is abandoned, so streaming costs count like any other (ADR 0025, ADR 0029).

The app makes up a new Conversation's id (a UUID); the first message creates it, titled after that message. A Conversation exists only once it has a message, and starting one needs no extra call. Conversations belong to the User, not the Household (ADR 0007), and cascade from `users` (ADR 0017).

## Considered options

- The AI SDK's UI message stream with `useChat` in the app: ties the app to the AI SDK and its message format, and persisting and Proposals would follow that format rather than ours.
- Server-Sent Events: the same line-per-event idea with more framing and no client advantage, since the app reads the stream itself anyway.
- WebSockets: a second protocol to run on Cloud Run for one screen.

## Consequences

- Only the latest 40 messages of a Conversation go to the model, which bounds the cost of long ones.
- The User's message is saved once the limits let it through, the Nutritionist's when its reply ends; a reply stopped by the app is saved as far as it got.
- Listing, reading, renaming and deleting Conversations do not need Pro, so a User who lost Pro still sees and can delete them.
- Context (Health Profile, Daily Targets, Red Flags) is added in the system prompt builder (`apps/api/src/nutritionist/prompt.ts`), and tools for Proposals in `nutritionist/tools.ts`; Proposals become new event types.
