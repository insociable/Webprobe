import { createHash } from "node:crypto";
import { organizationAudit } from "@agency-saas/db";
import { db } from "./database";

export function hashOrganizationAuditValue(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export async function recordOrganizationAudit(input: {
  organizationId: string;
  eventType:
    | "invite"
    | "resend"
    | "revoke"
    | "accept"
    | "role_change"
    | "remove";
  actorUserId: string;
  subject?: string;
  result: "success" | "refused" | "failed";
}): Promise<void> {
  try {
    await db.insert(organizationAudit).values({
      organizationId: input.organizationId,
      eventType: input.eventType,
      actorUserIdHash: hashOrganizationAuditValue(input.actorUserId),
      subjectHash: input.subject
        ? hashOrganizationAuditValue(input.subject)
        : null,
      result: input.result,
    });
  } catch {
    console.error("Organization audit write failed");
  }
}
