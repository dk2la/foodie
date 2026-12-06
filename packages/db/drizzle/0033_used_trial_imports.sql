CREATE TABLE "used_trial_imports" (
	"identity_hash" text PRIMARY KEY NOT NULL,
	"used" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
