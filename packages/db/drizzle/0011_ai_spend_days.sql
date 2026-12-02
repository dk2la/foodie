CREATE TABLE "ai_spend_days" (
	"day" date NOT NULL,
	"task" text NOT NULL,
	"requests" integer NOT NULL,
	"cost_usd" numeric(14, 6) NOT NULL,
	CONSTRAINT "ai_spend_days_day_task_pk" PRIMARY KEY("day","task")
);
--> statement-breakpoint
-- Hand-written: carry the spending logged so far into the AI Budget.
INSERT INTO "ai_spend_days" ("day", "task", "requests", "cost_usd")
SELECT ("created_at" AT TIME ZONE 'UTC')::date, "task", count(*), sum("cost_usd")
FROM "ai_requests" GROUP BY 1, 2;
