-- Additive: organization invitations (hashed single-use tokens) and team audit.
-- Parallel crawl work must not reuse this number; this file is self-contained.
CREATE TABLE "organization_audit" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"event_type" text NOT NULL,
	"actor_user_id_hash" text NOT NULL,
	"subject_hash" text,
	"result" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organization_audit_event_type" CHECK ("organization_audit"."event_type" in ('invite', 'resend', 'revoke', 'accept', 'role_change', 'remove')),
	CONSTRAINT "organization_audit_result" CHECK ("organization_audit"."result" in ('success', 'refused', 'failed')),
	CONSTRAINT "organization_audit_actor_user_id_hash" CHECK ("organization_audit"."actor_user_id_hash" ~ '^[a-f0-9]{64}$'),
	CONSTRAINT "organization_audit_subject_hash" CHECK ("organization_audit"."subject_hash" is null or "organization_audit"."subject_hash" ~ '^[a-f0-9]{64}$')
);
--> statement-breakpoint
CREATE TABLE "organization_invitations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"email" text NOT NULL,
	"role" "organization_role" NOT NULL,
	"token_hash" text NOT NULL,
	"invited_by_user_id" uuid,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"last_sent_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organization_invitations_email_normalized" CHECK ("organization_invitations"."email" = lower(btrim("organization_invitations"."email"))),
	CONSTRAINT "organization_invitations_token_hash_valid" CHECK ("organization_invitations"."token_hash" ~ '^[a-f0-9]{64}$'),
	CONSTRAINT "organization_invitations_status_exclusive" CHECK ("organization_invitations"."accepted_at" is null or "organization_invitations"."revoked_at" is null),
	CONSTRAINT "organization_invitations_expiry_after_created" CHECK ("organization_invitations"."expires_at" > "organization_invitations"."created_at")
);
--> statement-breakpoint
ALTER TABLE "organization_invitations" ADD CONSTRAINT "organization_invitations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_invitations" ADD CONSTRAINT "organization_invitations_invited_by_user_id_users_id_fk" FOREIGN KEY ("invited_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "organization_audit_org_created_idx" ON "organization_audit" USING btree ("organization_id","created_at","id");--> statement-breakpoint
CREATE UNIQUE INDEX "organization_invitations_token_hash_unique" ON "organization_invitations" USING btree ("token_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "organization_invitations_pending_org_email_unique" ON "organization_invitations" USING btree ("organization_id","email") WHERE "organization_invitations"."accepted_at" is null and "organization_invitations"."revoked_at" is null;--> statement-breakpoint
CREATE INDEX "organization_invitations_org_idx" ON "organization_invitations" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "organization_invitations_email_idx" ON "organization_invitations" USING btree ("email");