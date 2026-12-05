CREATE TABLE "plan_template_meals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"template_id" uuid NOT NULL,
	"day" integer NOT NULL,
	"meal_slot_id" uuid NOT NULL,
	"recipe_id" uuid NOT NULL,
	"servings" integer NOT NULL,
	"position" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "plan_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"household_id" uuid NOT NULL,
	"name" text NOT NULL,
	"days" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "plan_template_meals" ADD CONSTRAINT "plan_template_meals_template_id_plan_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."plan_templates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_template_meals" ADD CONSTRAINT "plan_template_meals_meal_slot_id_meal_slots_id_fk" FOREIGN KEY ("meal_slot_id") REFERENCES "public"."meal_slots"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_template_meals" ADD CONSTRAINT "plan_template_meals_recipe_id_recipes_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_templates" ADD CONSTRAINT "plan_templates_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "plan_template_meals_template_id_idx" ON "plan_template_meals" USING btree ("template_id");--> statement-breakpoint
CREATE INDEX "plan_template_meals_meal_slot_id_idx" ON "plan_template_meals" USING btree ("meal_slot_id");--> statement-breakpoint
CREATE INDEX "plan_template_meals_recipe_id_idx" ON "plan_template_meals" USING btree ("recipe_id");--> statement-breakpoint
CREATE INDEX "plan_templates_household_id_idx" ON "plan_templates" USING btree ("household_id");