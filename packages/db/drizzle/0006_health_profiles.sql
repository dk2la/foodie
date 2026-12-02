CREATE TABLE "disliked_products" (
	"user_id" text NOT NULL,
	"product_id" uuid NOT NULL,
	CONSTRAINT "disliked_products_user_id_product_id_pk" PRIMARY KEY("user_id","product_id")
);
--> statement-breakpoint
CREATE TABLE "health_profiles" (
	"user_id" text PRIMARY KEY NOT NULL,
	"consent_version" text NOT NULL,
	"consented_at" timestamp with time zone NOT NULL,
	"sex" text,
	"age" integer,
	"height_cm" real,
	"weight_kg" real,
	"activity_level" text,
	"goal" text,
	"pace" text,
	"body_fat_percent" real,
	"diet_type" text,
	"allergies" text[] DEFAULT '{}' NOT NULL,
	"red_flags" text[] DEFAULT '{}' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "disliked_products" ADD CONSTRAINT "disliked_products_user_id_health_profiles_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."health_profiles"("user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "disliked_products" ADD CONSTRAINT "disliked_products_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "health_profiles" ADD CONSTRAINT "health_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;