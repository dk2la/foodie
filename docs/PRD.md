# Foodie App — Product Requirements

Terms: see [GLOSSARY.md](../GLOSSARY.md). Architecture decisions: [docs/adr](./adr). Work order: [ROADMAP.md](./ROADMAP.md).

## Overview

A mobile app (iOS, Android) for people who cook at home. Three value loops:

1. **Collect recipes** from anywhere: the catalog, manual entry, websites, YouTube / TikTok / Instagram, text from ChatGPT.
2. **Plan meals** for specific dates and get a **shopping list** with one tap.
3. **Tailor eating to a goal** (weight loss, maintenance, muscle gain, a diet) with an AI nutritionist grounded in evidence-based formulas.

## Platforms and market

- iOS and Android (Expo / React Native). No web version of the app.
- UI languages: en (default), ru, fr, es, zh, pt, de, it, ja, ko.
- Metric units only (g, kg, ml, l, pcs, tsp, tbsp).
- Working name **Foodie App**. The final name and bundle ID are chosen before the first TestFlight.
- A minimal static site: privacy policy, terms, account deletion, support, universal links for recipes.

## Monetization

- Commercial product. **Pro** subscription: monthly and yearly (yearly ~40% off, 7-day trial on the yearly plan). Prices are set in RevenueCat.
- Any feature can be gated behind Pro via an entitlement, without a release.

| Free | Pro only |
|---|---|
| Catalog, Favorites, Fork | AI Import (video, social media, text), except 5 Trial Imports |
| Manual recipe creation and editing | Nutritionist (chat and Proposals) |
| Site Import (schema.org) | Translating a recipe into another language |
| Cooking Mode, Meal Plan, Plan Templates, Shopping List | |
| Health Profile and Daily Targets calculation, dietary restriction filters | |

- Pro has hidden fair-use Quotas (roughly 30 imports and 200 messages per day). A global AI Budget acts as a monthly kill switch. Everything is configurable in the server config.
- The product owner picks the AI models (OpenRouter); the user never sees a model choice.
- The paywall appears on the first attempt to use a Pro feature, not during onboarding.

## Account

- A Guest is created on first launch, with no sign-up.
- Later the Guest links Apple / Google / email (Sign in with Apple is required on iOS). Data is kept.
- Deleting the account with all its data is available in the app and on the website.
- Data belongs to the Household. In the first version a Household = one User; sharing (a shared Meal Plan and Shopping List) comes later, without reworking the data model.

## Onboarding

3–4 screens, each skippable:
1. Language (defaults to the system language).
2. Goal: lose weight / maintain / gain / just cook.
3. Diet type (vegetarian, vegan, halal, keto…), allergies and intolerances.
4. Body measurements for Daily Targets (optional, with consent to processing health data).

Then: the catalog, filtered by the answers.

## Recipes

**The recipe card** contains:
- title, short description, photo, Servings, time (prep / cook / total), difficulty, cuisine, tags;
- Ingredient Groups → Ingredients (quantity, unit, Product, a note like "finely chopped");
- Steps: text, an optional Step Timer, links to that step's Ingredients;
- Nutrition per serving (computed);
- Source: link and author for imported recipes. Third-party video thumbnails are not copied.
- Changing Servings rescales all quantities.

**Catalog**: ~200–300 recipes we generate (classics from various cuisines), Nutrition checked against USDA, translated into 10 languages, photos generated or commercially licensed stock. Read-only. Favorite saves a recipe as is; editing creates a Fork.

**Search and filters**: by title and Products, by tags, cuisine, time, and dietary restrictions (applied automatically from the Health Profile).

## Import

- **Manual entry**: a form with Product autocomplete from the reference database. Free.
- **Site Import**: paste a link → code reads schema.org/Recipe → a parser breaks down the ingredient lines → Import Draft. Free and doesn't use Trial Imports. If the page has no markup, AI Import is offered.
- **AI Import** (video, social media, text from ChatGPT):
  1. "Share" → Foodie App (share extension), or paste a link / text.
  2. The server fetches the description and subtitles; if there are none, the audio goes to a multimodal model.
  3. The model builds the recipe **directly in the user's UI language** and matches Ingredients to Products.
  4. The user sees the Import Draft, edits it, and confirms.
  - Fallback if the platform doesn't serve the video: "paste the description text".
  - Import is asynchronous: the user can leave the screen, and the result arrives as a notification.
  - Metric: import success rate per source.

## Cooking Mode

- A step-by-step screen with large type; the screen stays on.
- Each Step shows its Ingredients (scaled to the selected Servings).
- Step Timers, several in parallel; a notification when the app is in the background; Live Activity / Dynamic Island on iOS, an ongoing notification on Android.
- Later: voice "next / back".

## Meal Plan

- A calendar with dates. Default Meal Slots: breakfast, lunch, dinner, snack; the Household can rename, add, and remove them.
- A Meal Slot can hold several Planned Meals, each with its own Servings (e.g. cooking for 3 days → 6 servings).
- Daily Nutrition totals compared against Daily Targets.
- Plan Templates: save a date range as a template and apply it to other dates.

## Shopping List

- Built for any date range (1, 2, 3 days, a week…).
- Identical Products are summed with unit conversion ("1 onion" + "200 g onion" → "~350 g, ≈2 pcs").
- Grouped by Store Sections.
- Pantry Staples (salt, oil, spices) are excluded by default; they appear in a collapsed "check if you have these at home" block.
- Manual items and "bought" checkmarks (work offline).
- When the Meal Plan changes, the list is rebuilt; manual items and checkmarks are kept.
- "Share" as text.

## Health and Nutritionist

**Health Profile**: sex, age, height, weight, activity level, Goal and pace; optionally body fat %, allergies and intolerances, diet type, disliked Products.

**Daily Targets** are calculated by code, not the model: BMR via Mifflin–St Jeor (Katch–McArdle when body fat % is known) × activity factor = TDEE, then a deficit / surplus based on the Goal and a macronutrient split following guidelines (e.g. protein 1.6–2.2 g/kg when gaining). Free.

**Safety constraints**:
- a "not medical advice" disclaimer in onboarding and in the Nutritionist;
- no lower than ~1200 kcal (women) / ~1500 kcal (men), no faster than ~1% of body weight per week;
- Red Flags → the Nutritionist doesn't build a plan and recommends a doctor or dietitian;
- explicit consent to processing health data (GDPR special category).

**Nutritionist** (Pro):
- Conversations are saved as a list.
- Every request automatically includes the Health Profile, Goal, Daily Targets, and a summary of recipes and the Meal Plan.
- It can take actions: build a Meal Plan from the Household's recipes and the catalog, create a Recipe, replace a Planned Meal. Each action is a Proposal, applied only after confirmation.

## Offline

Works without a connection: viewing previously opened recipes, Cooking Mode and timers, Meal Plan, Shopping List and checkmarks. Edits sync to the server when the connection returns (last write wins). Import and the Nutritionist are online only.

## Notifications

| Type | Default |
|---|---|
| Step Timer finished | on |
| "Your Meal Plan starts tomorrow — is your shopping list ready?" | on |
| AI Import ready | on |
| Meal reminder | off |
| "Next week's Meal Plan isn't set up yet" | off |

Notification permission is requested the first time a timer starts (or on the first AI Import), not at launch.

## Design

Reference: heypocket.com — premium, minimalist, lots of white space, large short headings, a neutral base with color coming from food photos. First the design system and key screens in Paper (catalog, recipe card, Cooking Mode, Meal Plan, Shopping List, Nutritionist, paywall), then code.

## Metrics

- Import success rate by source.
- Number of Households with an active Meal Plan per week.
- Shopping List generations per week.
- Conversion to Pro, AI cost per user.

## Out of scope (for now)

- Shared Household (multiple Members) — planned; the model is ready.
- Voice control in Cooking Mode.
- A full marketing landing page.
- A web version of the app, non-metric units.
