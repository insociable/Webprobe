import { createHash } from "node:crypto";
import { accountRightsAudit } from "@agency-saas/db";
import { db } from "./database";

export function hashAccountRightsUserId(userId: string): string {
  return createHash("sha256").update(userId, "utf8").digest("hex");
}

export async function recordAccountRightsAudit(input: {
  eventType: "export" | "deletion";
  userId: string;
  result: "success" | "refused" | "failed";
}): Promise<void> {
  try {
    await db.insert(accountRightsAudit).values({
      eventType: input.eventType,
      userIdHash: hashAccountRightsUserId(input.userId),
      result: input.result,
    });
  } catch {
    console.error("Account rights audit write failed");
  }
}
