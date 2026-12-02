ALTER TABLE "products" ADD COLUMN "diet" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "allergens" text[];--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_diet_check" CHECK ("products"."diet" in ('omnivore', 'pescatarian', 'vegetarian', 'vegan'));--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_allergens_check" CHECK ("products"."allergens" <@ array['gluten', 'lactose', 'milk', 'eggs', 'peanuts', 'tree_nuts', 'soy', 'fish', 'shellfish', 'sesame']::text[]);