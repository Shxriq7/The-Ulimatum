ALTER TYPE "public"."message_status" ADD VALUE 'simulated';--> statement-breakpoint
CREATE INDEX "enrollments_client_prep_idx" ON "enrollments" USING btree ("client_id","prep_status");--> statement-breakpoint
CREATE INDEX "messages_client_dir_idx" ON "messages" USING btree ("client_id","direction","received_at");--> statement-breakpoint
CREATE INDEX "messages_enrollment_idx" ON "messages" USING btree ("enrollment_id");