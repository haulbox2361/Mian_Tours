ALTER TABLE "company_settings" ADD COLUMN "email_notifications_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "company_settings" ADD COLUMN "staff_notification_email" text;--> statement-breakpoint
ALTER TABLE "company_settings" ADD COLUMN "customer_email_confirmations" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "notifications_event_uidx" ON "notifications" USING btree ("channel","template_key","related_entity_type","related_entity_id",lower("recipient")) WHERE "notifications"."related_entity_id" is not null and "notifications"."recipient" is not null;--> statement-breakpoint
CREATE INDEX "notifications_due_idx" ON "notifications" USING btree ("next_attempt_at") WHERE "notifications"."status" = 'pending';--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_attempts" CHECK ("notifications"."attempts" >= 0);