# Foodie App — Stages and Tasks

The order is set so that each stage produces a working app I can use myself. Requirements: [PRD.md](./PRD.md); decisions: [adr/](./adr).

## Stack (summary)

| Layer | Technologies |
|---|---|
| Monorepo | pnpm workspaces, Turborepo, TypeScript strict, Biome |
| `apps/mobile` | Expo (New Architecture), Expo Router, TanStack Query + MMKV persist, Zustand, NativeWind, Reanimated, FlashList, expo-image, react-hook-form + Zod, i18next, expo-notifications, RevenueCat, EAS Build / Update |
| `apps/api` | Hono (Node) on AWS Lambda (Function URL + CloudFront, CDK in `infra/`), Hono RPC, Drizzle, Better Auth, Vercel AI SDK + OpenRouter |
| `apps/worker` | AI Import worker: `yt-dlp`, `ffmpeg`, a Lambda consuming an SQS queue |
| `apps/site` | Static pages on Cloudflare Pages |
| `packages/shared` | Zod schemas, Nutrition / Daily Targets calculations, Servings scaling, Shopping List aggregation |
| `packages/db` | Drizzle schema and migrations |
| Data | Postgres (Neon), Cloudflare R2 |
| Quality | Vitest (+ Testcontainers for Postgres), Maestro (E2E), GitHub Actions, Sentry, PostHog |

## Stage 0 — Foundation

- [ ] Monorepo: pnpm, Turborepo, Biome, shared tsconfig, Vitest.
- [ ] `apps/mobile`: Expo + Expo Router, NativeWind, i18next (10 languages, en by default), navigation skeleton (Catalog, Recipes, Plan, Shopping, Profile).
- [ ] `apps/api`: Hono, health check, Hono RPC client in the mobile app, deploy to AWS Lambda (ADR 0067, `docs/deploy.md`).
- [ ] `packages/db`: Drizzle, Neon connection, first migrations (User, Household, Member).
- [ ] Better Auth: Guest session on first launch.
- [ ] TanStack Query + MMKV persist, offline mutation queue.
- [ ] Sentry, PostHog, GitHub Actions (lint, tests, API deploy), EAS Build for iOS and Android.
- [ ] Design system and key screens in Paper (reference: heypocket.com) → tokens in NativeWind.

## Stage 1 — Recipes

- [ ] Products database: import USDA FoodData Central, Store Section, per-piece weight, names in 10 languages, search (full-text + `pg_trgm`).
- [x] Recipe model: Ingredient Groups, Ingredients, Steps with Step Timer and links to Ingredients, Servings, tags, Source.
- [ ] `packages/shared`: Servings scaling, unit conversion, Nutrition per serving (with tests).
- [ ] Manual creation and editing of Personal Recipes, Products autocomplete, photos in R2 (resized with `sharp`).
- [ ] Recipe screen.
- [ ] Catalog generation: LLM generation script, Nutrition verification, translations, photos; seeding Catalog Recipes.
- [ ] Favorites and Fork.
- [ ] Search and filters (tags, cuisine, time, dietary restrictions).

## Stage 2 — Cooking Mode

- [x] Step-by-step screen, large font, keep-awake, per-step Ingredients.
- [ ] Parallel Step Timers, local notifications, in-context permission prompt.
- [ ] Live Activity / Dynamic Island on iOS, ongoing notification on Android.

## Stage 3 — Meal Plan

- [ ] Meal Slots (4 by default, editable).
- [ ] Calendar, Planned Meals with their own Servings, several per Meal Slot.
- [ ] Daily Nutrition.
- [x] Plan Templates: save and apply to dates.

## Stage 4 — Shopping List

- [ ] Aggregation by Products over a date range with unit conversion (`packages/shared`, with tests).
- [ ] Grouping by Store Sections, Pantry Staples.
- [ ] Manual items, offline "bought" checkmarks.
- [x] Rebuild when the Meal Plan changes, keeping manual items and checkmarks.
- [ ] "Share" as text.

## Stage 5 — Health Profile, onboarding, legal

- [ ] Health Profile, Goal, consent to health data processing.
- [ ] Daily Targets, safe limits, Red Flags check (`packages/shared`, with tests).
- [ ] Comparing daily Nutrition with Daily Targets in the Meal Plan.
- [ ] Onboarding (3–4 skippable screens), catalog filtering based on answers.
- [ ] Disclaimers, account deletion with all data.
- [ ] `apps/site`: privacy policy, terms, account deletion, support, universal links.

## Stage 6 — Monetization and AI controls

- [ ] RevenueCat: products (monthly, yearly + trial), `pro` entitlement, webhooks to the API.
- [ ] Entitlement checks on server and client, paywall (RevenueCat Paywalls) when trying to use a Pro feature.
- [ ] Server config: models per task, Quotas, fair-use limits, AI Budget.
- [ ] AI request cost log, AI Budget kill switch.
- [ ] Linking a Guest to Apple / Google / email.

## Stage 7 — Import

- [x] Site Import: read schema.org/Recipe, ingredient line parser, matching to Products, Import Draft.
- [x] Import Draft review in the recipe form (unmatched Ingredients highlighted), drafts list, discard; AI Import offered when a page has no recipe markup.
- [x] AI Import from text: structured output via Zod schema, recipe in the UI language.
- [ ] Trial Imports (5), Pro check.
- [ ] Share extension (iOS and Android).
- [ ] `apps/worker`: description and subtitles → audio → multimodal model; job statuses, SQS queue, ready notification.
- [ ] "Paste the text" fallback, success rate metric per source.

## Stage 8 — Nutritionist

- [x] Conversations, streaming responses.
- [ ] Context: Health Profile, Goal, Daily Targets, summary of recipes and Meal Plan.
- [ ] Tools (tool calling): build a Meal Plan, create a Recipe, replace a Planned Meal → Proposals with confirmation.
- [ ] Safeguards: disclaimer, Red Flags, safe limits checked by code before and after the model.
- [ ] Recipe translation (Pro).

## Stage 9 — Notifications and release

- [x] Remaining notifications: "Meal Plan starts tomorrow", meal reminders, "No Meal Plan for the week yet", settings.
- [ ] Final name, bundle ID, icon, App Store Connect / Google Play Console.
- [ ] Maestro E2E for key flows, TestFlight and Google Play internal testing.
- [ ] Store listings in 10 languages, screenshots.

## Later

- Shared Household: inviting a Member, shared Meal Plan and Shopping List.
- Voice control in Cooking Mode.
- Pocket-style marketing landing page.
- AI Import cache by canonical link, so a link imported once is not sent to the model again (#211).
- Rate limit on all API routes before launch (#212).
- Shared infrastructure template in its own repository (CDK, deploy workflows, app skeleton) for the owner's other mobile apps.
- Local run guide: Postgres in Docker, the API on `localhost`, a development build from EAS on the phone.
