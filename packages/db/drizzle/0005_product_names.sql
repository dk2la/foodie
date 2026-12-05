CREATE TABLE "product_names" (
	"product_id" uuid NOT NULL,
	"language" text NOT NULL,
	"name" text NOT NULL,
	"search_vector" "tsvector" GENERATED ALWAYS AS (to_tsvector(case language when 'ru' then 'russian'::regconfig when 'fr' then 'french'::regconfig when 'es' then 'spanish'::regconfig when 'pt' then 'portuguese'::regconfig when 'de' then 'german'::regconfig when 'it' then 'italian'::regconfig else 'simple'::regconfig end, name)) STORED,
	CONSTRAINT "product_names_product_id_language_pk" PRIMARY KEY("product_id","language")
);
--> statement-breakpoint
ALTER TABLE "product_names" ADD CONSTRAINT "product_names_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "product_names_search_vector_idx" ON "product_names" USING gin ("search_vector");--> statement-breakpoint
CREATE INDEX "product_names_name_trgm_idx" ON "product_names" USING gin ("name" gin_trgm_ops);