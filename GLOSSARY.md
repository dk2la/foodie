# Foodie App

An app for collecting recipes from any source, planning meals around them for specific dates, and getting a ready-made shopping list. An AI nutritionist tailors meals to the user's goals.

Terms are written in English in code, exactly as in the headings here.

## People and access

**User**:
A person who uses the app. Can be a Guest or have a linked account.
_Avoid_: Account, customer

**Guest**:
A User with no linked sign-in method (Apple, Google, email), created automatically on first launch.
_Avoid_: Anonymous, unregistered

**Household**:
Owner of all personal data: recipes, Meal Plan, Shopping List. For now a Household has exactly one Member.
_Avoid_: Family, team, workspace

**Member**:
A User who belongs to a Household.

**Pro**:
Subscriber status that unlocks AI features.
_Avoid_: Premium, paid, subscriber tier

## Recipes

**Recipe**:
A description of a dish: Ingredients, Steps, number of Servings, and Nutrition.
_Avoid_: Dish, card

**Catalog Recipe**:
A Recipe from the shared Foodie App catalog, the same for everyone and not editable by users.
_Avoid_: Preloaded recipe, system recipe

**Personal Recipe**:
A Recipe owned by a Household: created manually, imported, or obtained through a Fork.
_Avoid_: Custom recipe, user recipe

**Fork**:
A Personal Recipe created as a copy of a Catalog Recipe at the moment the user starts editing it.
_Avoid_: Copy, clone

**Favorite**:
A mark that a Household has saved a Catalog Recipe unchanged.
_Avoid_: Bookmark, like

**Product**:
A food from the reference database with known nutritional values, e.g. "yellow onion".
_Avoid_: Food, item, grocery

**Ingredient**:
A line in a Recipe: the quantity and unit of a specific Product, plus a prep note.
_Avoid_: Component

**Ingredient Group**:
A named part of the Ingredients list within a Recipe, e.g. "for the sauce".
_Avoid_: Section

**Step**:
A single cooking action in a Recipe. May have a Step Timer.
_Avoid_: Instruction, direction

**Step Timer**:
A duration stated in a Step that can be started as a timer from the Recipe card or Cooking Mode. Several can run at once; each can be paused, resumed and cancelled, and keeps running when the user leaves the screen.

**Servings**:
The number of portions the Ingredient quantities are calculated for.
_Avoid_: Portions, yield

**Nutrition**:
Calories, protein, fat, and carbohydrates per serving of a Recipe.
_Avoid_: Macros, KBZhU (in code)

**Source**:
Where a Recipe came from: a link to the original and its author.
_Avoid_: Origin, attribution

**Recipe Link**:
A web address of a Catalog Recipe that a user shares. Opens the Recipe in the app when it is installed, otherwise a page with its title and store links.
_Avoid_: Deep link, share URL

**Cooking Mode**:
Step-by-step walkthrough of a Recipe while cooking.

## Import

**Import**:
Turning external material (a link, video, or text) into a Personal Recipe.

**Site Import**:
Import from a page containing schema.org/Recipe markup. Free.

**AI Import**:
Import in which a language model assembles the Recipe from a video, social media post, or arbitrary text. Requires Pro or a Trial Import.

**Trial Import**:
One of five lifetime AI Imports available without Pro.

**Import Draft**:
The result of an Import, which the user reviews and confirms before it becomes a Personal Recipe.

## Planning

**Meal Plan**:
The Household's calendar: what will be cooked and when.
_Avoid_: Menu, diet, schedule

**Meal Slot**:
A named meal of the day, e.g. "breakfast". A Household can rename, add, reorder, and remove them.
_Avoid_: Meal, meal type

**Planned Meal**:
A Recipe placed in a Meal Slot on a specific date, with its own number of Servings.
_Avoid_: Entry, scheduled recipe

**Plan Template**:
A saved set of Planned Meals without dates that can be applied to another date range.
_Avoid_: Preset

**Shopping List**:
A list of what to buy for the Planned Meals in a selected date range.
_Avoid_: Grocery list, basket

**Shopping Item**:
A line in a Shopping List: the total quantity of one Product, or a manual entry.

**Pantry Staple**:
A Product the Household usually has at home, so it is left out of the Shopping List by default.
_Avoid_: Stock, inventory

**Store Section**:
A store department used to group Shopping Items.
_Avoid_: Aisle, category

## Nutrition and health

**Health Profile**:
Body measurements, activity level, dietary restrictions, and consent to process this data.
_Avoid_: Body profile, stats

**Goal**:
What the User wants to achieve: lose weight, maintain, gain mass, or just cook, at a chosen pace.

**Daily Targets**:
The daily calorie and macronutrient allowance calculated from the Health Profile and Goal.
_Avoid_: Norm, budget, limits

**Red Flag**:
A condition in the Health Profile (pregnancy, diabetes, kidney disease, an eating disorder, age under 18) for which the Nutritionist declines to build a plan and refers the user to a doctor.

**Nutritionist**:
An in-app AI conversational partner that discusses nutrition and suggests changes.
_Avoid_: Bot, assistant, coach

**Conversation**:
A saved exchange with the Nutritionist.
_Avoid_: Chat, thread, session

**Proposal**:
A change suggested by the Nutritionist (a new Recipe, a Meal Plan edit) that is applied only after the user confirms it.
_Avoid_: Suggestion, AI draft

## Limits

**Quota**:
A server-defined limit on AI usage per period.

**AI Budget**:
The overall monthly AI spending cap; once exceeded, AI features are temporarily disabled.
