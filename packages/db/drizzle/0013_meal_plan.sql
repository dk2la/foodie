CREATE TABLE "meal_slots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"name" text,
	"default_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "planned_meals" (
	"id" uuid PRIMARY KEY NOT NULL,
	"household_id" uuid NOT NULL,
	"meal_slot_id" uuid NOT NULL,
	"recipe_id" uuid NOT NULL,
	"date" date NOT NULL,
	"servings" integer NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "meal_slots" ADD CONSTRAINT "meal_slots_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "planned_meals" ADD CONSTRAINT "planned_meals_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "planned_meals" ADD CONSTRAINT "planned_meals_meal_slot_id_meal_slots_id_fk" FOREIGN KEY ("meal_slot_id") REFERENCES "public"."meal_slots"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "planned_meals" ADD CONSTRAINT "planned_meals_recipe_id_recipes_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "meal_slots_household_id_idx" ON "meal_slots" USING btree ("household_id");--> statement-breakpoint
CREATE INDEX "planned_meals_household_id_date_idx" ON "planned_meals" USING btree ("household_id","date");--> statement-breakpoint
CREATE INDEX "planned_meals_meal_slot_id_idx" ON "planned_meals" USING btree ("meal_slot_id");--> statement-breakpoint
CREATE INDEX "planned_meals_recipe_id_idx" ON "planned_meals" USING btree ("recipe_id");--> statement-breakpoint
-- Hand-written: Households created before this migration get the default Meal Slots too.
INSERT INTO "meal_slots" ("household_id", "position", "default_name")
SELECT h."id", s."position", s."default_name"
FROM "households" h
CROSS JOIN (VALUES (0, 'breakfast'), (1, 'lunch'), (2, 'dinner'), (3, 'snack')) AS s("position", "default_name");