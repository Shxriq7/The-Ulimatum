ALTER TABLE "clients" ADD COLUMN "autopilot_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "paused_reason" text;