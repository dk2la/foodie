ALTER TABLE "shopping_items" ADD COLUMN "bought" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "shopping_items" ADD COLUMN "changed_at" timestamp with time zone;