ALTER TABLE "users" ADD COLUMN "trial_imports_used" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "import_jobs" ADD COLUMN "trial" boolean DEFAULT false NOT NULL;