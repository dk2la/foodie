CREATE TABLE "recipe_translations" (
	"recipe_id" uuid NOT NULL,
	"language" text NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"group_names" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"ingredients" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"steps" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "recipe_translations_recipe_id_language_pk" PRIMARY KEY("recipe_id","language")
);
--> statement-breakpoint
ALTER TABLE "recipes" ALTER COLUMN "household_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "recipe_translations" ADD CONSTRAINT "recipe_translations_recipe_id_recipes_id_fk" FOREIGN KEY ("recipe_id") REFERENCES "public"."recipes"("id") ON DELETE cascade ON UPDATE no action;