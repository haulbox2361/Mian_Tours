CREATE TABLE "pricing_adjustments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"calc" text NOT NULL,
	"percent_bp" integer,
	"amount_minor" bigint,
	"currency_code" char(3),
	"per" text DEFAULT 'trip' NOT NULL,
	"applies_to" jsonb DEFAULT '["accommodation","transport","meals","services"]'::jsonb NOT NULL,
	"season_id" uuid,
	"code" text,
	"valid_from" date,
	"valid_to" date,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"is_sample" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pa_kind" CHECK ("pricing_adjustments"."kind" in ('fee','surcharge','discount','tax')),
	CONSTRAINT "pa_calc" CHECK ("pricing_adjustments"."calc" in ('percent','fixed')),
	CONSTRAINT "pa_per" CHECK ("pricing_adjustments"."per" in ('trip','person')),
	CONSTRAINT "pa_value" CHECK (("pricing_adjustments"."calc" = 'percent' and "pricing_adjustments"."percent_bp" is not null and "pricing_adjustments"."percent_bp" between 1 and 10000 and "pricing_adjustments"."amount_minor" is null and "pricing_adjustments"."currency_code" is null) or ("pricing_adjustments"."calc" = 'fixed' and "pricing_adjustments"."amount_minor" is not null and "pricing_adjustments"."amount_minor" > 0 and "pricing_adjustments"."currency_code" is not null and "pricing_adjustments"."percent_bp" is null)),
	CONSTRAINT "pa_applies_to" CHECK (jsonb_typeof("pricing_adjustments"."applies_to") = 'array' and jsonb_array_length("pricing_adjustments"."applies_to") > 0 and "pricing_adjustments"."applies_to" <@ '["accommodation","transport","meals","services"]'::jsonb),
	CONSTRAINT "pa_code_discount_only" CHECK ("pricing_adjustments"."code" is null or "pricing_adjustments"."kind" = 'discount'),
	CONSTRAINT "pa_code_format" CHECK ("pricing_adjustments"."code" is null or "pricing_adjustments"."code" ~ '^[A-Za-z0-9_-]{3,32}$'),
	CONSTRAINT "pa_valid_dates" CHECK ("pricing_adjustments"."valid_from" is null or "pricing_adjustments"."valid_to" is null or "pricing_adjustments"."valid_to" >= "pricing_adjustments"."valid_from")
);
--> statement-breakpoint
ALTER TABLE "custom_tour_inquiries" ADD COLUMN "plan_fingerprint" text;--> statement-breakpoint
ALTER TABLE "pricing_adjustments" ADD CONSTRAINT "pricing_adjustments_currency_code_currencies_code_fk" FOREIGN KEY ("currency_code") REFERENCES "public"."currencies"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pricing_adjustments" ADD CONSTRAINT "pricing_adjustments_season_id_seasons_id_fk" FOREIGN KEY ("season_id") REFERENCES "public"."seasons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pa_code_uidx" ON "pricing_adjustments" USING btree (lower("code")) WHERE "pricing_adjustments"."code" is not null;--> statement-breakpoint
CREATE INDEX "pa_active_idx" ON "pricing_adjustments" USING btree ("is_active","kind");--> statement-breakpoint
CREATE UNIQUE INDEX "cti_open_plan_uidx" ON "custom_tour_inquiries" USING btree ("customer_id","plan_fingerprint") WHERE "custom_tour_inquiries"."plan_fingerprint" is not null and "custom_tour_inquiries"."status" in ('new_inquiry','pending_review','contacted','quotation_sent');
--> statement-breakpoint
-- Same protections as every other table (0001 only covered tables that existed at the time).
ALTER TABLE "pricing_adjustments" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE TRIGGER trg_set_updated_at BEFORE UPDATE ON "pricing_adjustments" FOR EACH ROW EXECUTE FUNCTION set_updated_at();
