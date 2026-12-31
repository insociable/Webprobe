-- Additive and reversible: DROP TABLE "stripe_customer_cleanup_tasks"; DROP TABLE "account_rights_audit";
CREATE TABLE "account_rights_audit" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_type" text NOT NULL,
	"user_id_hash" text NOT NULL,
	"result" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "account_rights_audit_event_type" CHECK ("account_rights_audit"."event_type" in ('export', 'deletion')),
	CONSTRAINT "account_rights_audit_result" CHECK ("account_rights_audit"."result" in ('success', 'refused', 'failed')),
	CONSTRAINT "account_rights_audit_user_id_hash" CHECK ("account_rights_audit"."user_id_hash" ~ '^[a-f0-9]{64}$')
);
--> statement-breakpoint
CREATE TABLE "stripe_customer_cleanup_tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_id" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error_code" text,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stripe_customer_cleanup_tasks_attempts_nonnegative" CHECK ("stripe_customer_cleanup_tasks"."attempts" >= 0),
	CONSTRAINT "stripe_customer_cleanup_tasks_customer_id_not_blank" CHECK (length(btrim("stripe_customer_cleanup_tasks"."customer_id")) > 0)
);
--> statement-breakpoint
CREATE INDEX "account_rights_audit_created_idx" ON "account_rights_audit" USING btree ("created_at","id");--> statement-breakpoint
CREATE UNIQUE INDEX "stripe_customer_cleanup_tasks_customer_unique" ON "stripe_customer_cleanup_tasks" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "stripe_customer_cleanup_tasks_due_idx" ON "stripe_customer_cleanup_tasks" USING btree ("next_attempt_at","id");