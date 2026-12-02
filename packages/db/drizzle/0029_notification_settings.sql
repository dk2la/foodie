CREATE TABLE "notification_settings" (
	"user_id" text PRIMARY KEY NOT NULL,
	"step_timer" boolean NOT NULL,
	"plan_starts_tomorrow" boolean NOT NULL,
	"plan_starts_tomorrow_at" smallint NOT NULL,
	"import_ready" boolean NOT NULL,
	"meal_reminder" boolean NOT NULL,
	"meal_times" jsonb NOT NULL,
	"next_week_plan" boolean NOT NULL,
	"next_week_plan_at" smallint NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "notification_settings" ADD CONSTRAINT "notification_settings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;