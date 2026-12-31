-- Additive: lightweight uptime monitors, incidents, daily stats, notification channels and alert deliveries.
CREATE TABLE "alert_deliveries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"site_id" uuid,
	"channel_id" uuid NOT NULL,
	"event_kind" text NOT NULL,
	"dedupe_key" text NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"lease_until" timestamp with time zone,
	"sent_at" timestamp with time zone,
	"last_error_code" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "alert_deliveries_event_kind_valid" CHECK ("alert_deliveries"."event_kind" in ('incident-open', 'incident-close', 'tls-expiry', 'scan-score-drop', 'test')),
	CONSTRAINT "alert_deliveries_status_valid" CHECK ("alert_deliveries"."status" in ('pending', 'sending', 'sent', 'failed')),
	CONSTRAINT "alert_deliveries_attempt_count_nonnegative" CHECK ("alert_deliveries"."attempt_count" >= 0),
	CONSTRAINT "alert_deliveries_dedupe_not_blank" CHECK (length(btrim("alert_deliveries"."dedupe_key")) > 0)
);
--> statement-breakpoint
CREATE TABLE "notification_channels" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"destination_ciphertext" text,
	"destination_hint" text,
	"hmac_secret_ciphertext" text,
	"email_member_user_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"alert_incident_open" boolean DEFAULT true NOT NULL,
	"alert_incident_close" boolean DEFAULT true NOT NULL,
	"alert_tls_expiry" boolean DEFAULT true NOT NULL,
	"alert_scan_score_drop" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notification_channels_kind_valid" CHECK ("notification_channels"."kind" in ('email', 'webhook', 'slack', 'discord')),
	CONSTRAINT "notification_channels_name_not_blank" CHECK (length(btrim("notification_channels"."name")) > 0),
	CONSTRAINT "notification_channels_email_members_array" CHECK (jsonb_typeof("notification_channels"."email_member_user_ids") = 'array')
);
--> statement-breakpoint
CREATE TABLE "uptime_checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"monitor_id" uuid NOT NULL,
	"url" text NOT NULL,
	"scheduled_for" timestamp with time zone NOT NULL,
	"is_recheck" boolean DEFAULT false NOT NULL,
	"ok" boolean NOT NULL,
	"status_code" integer,
	"duration_ms" integer,
	"tls_days_remaining" integer,
	"final_url" text,
	"error_kind" text,
	"error_code" text,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uptime_checks_url_not_blank" CHECK (length(btrim("uptime_checks"."url")) > 0),
	CONSTRAINT "uptime_checks_duration_nonnegative" CHECK ("uptime_checks"."duration_ms" is null or "uptime_checks"."duration_ms" >= 0)
);
--> statement-breakpoint
CREATE TABLE "uptime_daily_stats" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"day" date NOT NULL,
	"checks_total" integer DEFAULT 0 NOT NULL,
	"checks_success" integer DEFAULT 0 NOT NULL,
	"duration_ms_sum" integer DEFAULT 0 NOT NULL,
	"duration_samples" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "uptime_daily_stats_counts_valid" CHECK ("uptime_daily_stats"."checks_total" >= 0 and "uptime_daily_stats"."checks_success" >= 0 and "uptime_daily_stats"."checks_success" <= "uptime_daily_stats"."checks_total" and "uptime_daily_stats"."duration_ms_sum" >= 0 and "uptime_daily_stats"."duration_samples" >= 0)
);
--> statement-breakpoint
CREATE TABLE "uptime_incidents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"monitor_id" uuid NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	"failure_count" integer DEFAULT 1 NOT NULL,
	"last_error_kind" text,
	"last_status_code" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uptime_incidents_status_valid" CHECK ("uptime_incidents"."status" in ('open', 'closed')),
	CONSTRAINT "uptime_incidents_closed_after_open" CHECK ("uptime_incidents"."closed_at" is null or "uptime_incidents"."closed_at" >= "uptime_incidents"."opened_at"),
	CONSTRAINT "uptime_incidents_failure_count_positive" CHECK ("uptime_incidents"."failure_count" > 0)
);
--> statement-breakpoint
CREATE TABLE "uptime_monitors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"interval_minutes" integer DEFAULT 5 NOT NULL,
	"extra_urls" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"failure_threshold" integer DEFAULT 2 NOT NULL,
	"current_status" text DEFAULT 'unknown' NOT NULL,
	"consecutive_failures" integer DEFAULT 0 NOT NULL,
	"awaiting_recheck" boolean DEFAULT false NOT NULL,
	"next_check_at" timestamp with time zone,
	"last_claimed_at" timestamp with time zone,
	"last_scheduled_for" timestamp with time zone,
	"last_check_at" timestamp with time zone,
	"last_success_at" timestamp with time zone,
	"last_failure_at" timestamp with time zone,
	"last_status_code" integer,
	"last_duration_ms" integer,
	"last_tls_days_remaining" integer,
	"last_final_url" text,
	"muted_until" timestamp with time zone,
	"maintenance_until" timestamp with time zone,
	"last_tls_alert_on" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uptime_monitors_interval_allowed" CHECK ("uptime_monitors"."interval_minutes" in (1, 5, 15, 60)),
	CONSTRAINT "uptime_monitors_failure_threshold_range" CHECK ("uptime_monitors"."failure_threshold" between 1 and 10),
	CONSTRAINT "uptime_monitors_status_valid" CHECK ("uptime_monitors"."current_status" in ('unknown', 'up', 'down', 'paused')),
	CONSTRAINT "uptime_monitors_consecutive_failures_nonnegative" CHECK ("uptime_monitors"."consecutive_failures" >= 0),
	CONSTRAINT "uptime_monitors_extra_urls_array" CHECK (jsonb_typeof("uptime_monitors"."extra_urls") = 'array' and jsonb_array_length("uptime_monitors"."extra_urls") <= 3)
);
--> statement-breakpoint
ALTER TABLE "alert_deliveries" ADD CONSTRAINT "alert_deliveries_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alert_deliveries" ADD CONSTRAINT "alert_deliveries_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alert_deliveries" ADD CONSTRAINT "alert_deliveries_channel_id_notification_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."notification_channels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_channels" ADD CONSTRAINT "notification_channels_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uptime_checks" ADD CONSTRAINT "uptime_checks_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uptime_checks" ADD CONSTRAINT "uptime_checks_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uptime_checks" ADD CONSTRAINT "uptime_checks_monitor_id_uptime_monitors_id_fk" FOREIGN KEY ("monitor_id") REFERENCES "public"."uptime_monitors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uptime_daily_stats" ADD CONSTRAINT "uptime_daily_stats_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uptime_daily_stats" ADD CONSTRAINT "uptime_daily_stats_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uptime_incidents" ADD CONSTRAINT "uptime_incidents_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uptime_incidents" ADD CONSTRAINT "uptime_incidents_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uptime_incidents" ADD CONSTRAINT "uptime_incidents_monitor_id_uptime_monitors_id_fk" FOREIGN KEY ("monitor_id") REFERENCES "public"."uptime_monitors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uptime_monitors" ADD CONSTRAINT "uptime_monitors_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "uptime_monitors" ADD CONSTRAINT "uptime_monitors_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "alert_deliveries_channel_dedupe_unique" ON "alert_deliveries" USING btree ("channel_id","dedupe_key");--> statement-breakpoint
CREATE INDEX "alert_deliveries_org_idx" ON "alert_deliveries" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "alert_deliveries_due_idx" ON "alert_deliveries" USING btree ("next_attempt_at") WHERE "alert_deliveries"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "alert_deliveries_lease_idx" ON "alert_deliveries" USING btree ("lease_until") WHERE "alert_deliveries"."status" = 'sending';--> statement-breakpoint
CREATE INDEX "notification_channels_org_idx" ON "notification_channels" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uptime_checks_monitor_slot_url_recheck_unique" ON "uptime_checks" USING btree ("monitor_id","scheduled_for","url","is_recheck");--> statement-breakpoint
CREATE INDEX "uptime_checks_site_checked_idx" ON "uptime_checks" USING btree ("site_id","checked_at");--> statement-breakpoint
CREATE INDEX "uptime_checks_checked_idx" ON "uptime_checks" USING btree ("checked_at");--> statement-breakpoint
CREATE UNIQUE INDEX "uptime_daily_stats_site_day_unique" ON "uptime_daily_stats" USING btree ("site_id","day");--> statement-breakpoint
CREATE INDEX "uptime_daily_stats_org_day_idx" ON "uptime_daily_stats" USING btree ("organization_id","day");--> statement-breakpoint
CREATE UNIQUE INDEX "uptime_incidents_site_open_unique" ON "uptime_incidents" USING btree ("site_id") WHERE "uptime_incidents"."status" = 'open';--> statement-breakpoint
CREATE INDEX "uptime_incidents_site_opened_idx" ON "uptime_incidents" USING btree ("site_id","opened_at");--> statement-breakpoint
CREATE INDEX "uptime_incidents_org_idx" ON "uptime_incidents" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uptime_monitors_site_unique" ON "uptime_monitors" USING btree ("site_id");--> statement-breakpoint
CREATE INDEX "uptime_monitors_org_idx" ON "uptime_monitors" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "uptime_monitors_due_idx" ON "uptime_monitors" USING btree ("next_check_at") WHERE "uptime_monitors"."enabled" = true;--> statement-breakpoint
CREATE INDEX "uptime_monitors_status_idx" ON "uptime_monitors" USING btree ("organization_id","current_status");