ALTER TABLE "products" ADD COLUMN "piece_weight_g" real;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "density_g_per_ml" real;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "store_section" text DEFAULT 'other' NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "pantry_staple" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_store_section_check" CHECK ("products"."store_section" in ('produce', 'bakery', 'meat', 'fish', 'dairy', 'frozen', 'grains', 'baking', 'canned', 'condiments', 'spices', 'nuts', 'sweets', 'drinks', 'other'));