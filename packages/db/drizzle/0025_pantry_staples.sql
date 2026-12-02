CREATE TABLE "pantry_staples" (
	"household_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"pantry_staple" boolean NOT NULL,
	"changed_at" timestamp with time zone NOT NULL,
	CONSTRAINT "pantry_staples_household_id_product_id_pk" PRIMARY KEY("household_id","product_id")
);
--> statement-breakpoint
ALTER TABLE "pantry_staples" ADD CONSTRAINT "pantry_staples_household_id_households_id_fk" FOREIGN KEY ("household_id") REFERENCES "public"."households"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pantry_staples" ADD CONSTRAINT "pantry_staples_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;