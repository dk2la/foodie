ALTER TABLE "import_jobs" ADD COLUMN "kind" text DEFAULT 'text' NOT NULL;--> statement-breakpoint
ALTER TABLE "import_jobs" ADD COLUMN "source_url" text;