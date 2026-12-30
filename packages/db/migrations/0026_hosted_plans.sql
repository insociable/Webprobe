CREATE TABLE "deep_usage" (
	"organization_id" uuid NOT NULL,
	"month" text NOT NULL,
	"used" integer NOT NULL,
	CONSTRAINT "deep_usage_positive" CHECK ("deep_usage"."used" > 0)
);
--> statement-breakpoint
CREATE TABLE "organization_billing" (
	"organization_id" uuid PRIMARY KEY NOT NULL,
	"customer_id" text NOT NULL,
	"subscription_id" text,
	"checkout_id" text,
	"pro_until" timestamp with time zone,
	"cancel_at_period_end" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organization_billing_customer_id_unique" UNIQUE("customer_id"),
	CONSTRAINT "organization_billing_subscription_id_unique" UNIQUE("subscription_id")
);
--> statement-breakpoint
CREATE TABLE "site_alert_thresholds" (
	"membership_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"minimum_severity" "severity" NOT NULL,
	CONSTRAINT "alert_threshold_allowed" CHECK ("site_alert_thresholds"."minimum_severity" in ('medium','high','critical'))
);
--> statement-breakpoint
ALTER TABLE "deep_usage" ADD CONSTRAINT "deep_usage_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_billing" ADD CONSTRAINT "organization_billing_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_alert_thresholds" ADD CONSTRAINT "site_alert_thresholds_membership_id_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."memberships"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_alert_thresholds" ADD CONSTRAINT "site_alert_thresholds_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "deep_usage_org_month" ON "deep_usage" USING btree ("organization_id","month");--> statement-breakpoint
CREATE UNIQUE INDEX "alert_threshold_member_site" ON "site_alert_thresholds" USING btree ("membership_id","site_id");