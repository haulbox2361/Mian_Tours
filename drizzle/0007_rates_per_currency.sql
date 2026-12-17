DROP INDEX "room_rates_unique_idx";--> statement-breakpoint
DROP INDEX "service_rates_unique_idx";--> statement-breakpoint
CREATE UNIQUE INDEX "room_rates_unique_idx" ON "room_rates" USING btree ("room_type_id",coalesce("season_id", '00000000-0000-0000-0000-000000000000'::uuid),"currency_code");--> statement-breakpoint
CREATE UNIQUE INDEX "service_rates_unique_idx" ON "service_rates" USING btree ("service_id",coalesce("season_id", '00000000-0000-0000-0000-000000000000'::uuid),"currency_code");