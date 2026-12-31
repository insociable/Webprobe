import {
  UPTIME_ALERT_COOLDOWN_MS,
  UPTIME_MAX_WEBHOOK_ATTEMPTS,
} from "@agency-saas/contracts";
import {
  alertDeliveries,
  memberships,
  notificationChannels,
  sites,
  uptimeMonitors,
  users,
} from "@agency-saas/db";
import { decryptSecret, getSecretEncryptionKey } from "@agency-saas/security";
import { and, asc, eq, isNotNull, lte, or, sql } from "drizzle-orm";
import { isAlertSuppressed } from "./uptime-incident.js";
import type { Logger } from "pino";
import { getDatabase } from "./database.js";
import { getSmtpTransporter } from "./smtp.js";
import {
  discordPayload,
  postWebhookJson,
  signWebhookBody,
  slackPayload,
  WEBHOOK_SIGNATURE_HEADER,
  WEBHOOK_TIMESTAMP_HEADER,
  webhookRetryDelayMs,
} from "./webhook-delivery.js";

export type AlertEventKind =
  | "incident-open"
  | "incident-close"
  | "tls-expiry"
  | "scan-score-drop"
  | "test";

export type AlertPayload = {
  event: AlertEventKind;
  occurredAt: string;
  organizationId: string;
  siteId: string | null;
  siteName: string | null;
  siteUrl: string | null;
  summary: string;
  details?: Record<string, unknown>;
};

function channelWantsEvent(
  channel: typeof notificationChannels.$inferSelect,
  event: AlertEventKind,
): boolean {
  if (event === "test") return true;
  if (event === "incident-open") return channel.alertIncidentOpen;
  if (event === "incident-close") return channel.alertIncidentClose;
  if (event === "tls-expiry") return channel.alertTlsExpiry;
  return channel.alertScanScoreDrop;
}

export async function enqueueAlertDeliveries(input: {
  organizationId: string;
  siteId: string | null;
  eventKind: AlertEventKind;
  dedupeKey: string;
  payload: AlertPayload;
  now?: Date;
  skipCooldown?: boolean;
}): Promise<number> {
  const { db } = getDatabase();
  const now = input.now ?? new Date();
  const channels = await db
    .select()
    .from(notificationChannels)
    .where(
      and(
        eq(notificationChannels.organizationId, input.organizationId),
        eq(notificationChannels.enabled, true),
      ),
    );

  let created = 0;
  for (const channel of channels) {
    if (!channelWantsEvent(channel, input.eventKind)) continue;

    const skipCooldown =
      input.skipCooldown ||
      input.eventKind === "test" ||
      input.eventKind === "incident-open" ||
      input.eventKind === "incident-close";
    if (!skipCooldown) {
      const cooldownSince = new Date(now.getTime() - UPTIME_ALERT_COOLDOWN_MS);
      const recent = await db
        .select({ id: alertDeliveries.id })
        .from(alertDeliveries)
        .where(
          and(
            eq(alertDeliveries.channelId, channel.id),
            eq(alertDeliveries.eventKind, input.eventKind),
            input.siteId
              ? eq(alertDeliveries.siteId, input.siteId)
              : sql`${alertDeliveries.siteId} is null`,
            sql`${alertDeliveries.createdAt} >= ${cooldownSince.toISOString()}::timestamptz`,
          ),
        )
        .limit(1);
      if (recent.length > 0) continue;
    }

    const inserted = await db
      .insert(alertDeliveries)
      .values({
        organizationId: input.organizationId,
        siteId: input.siteId,
        channelId: channel.id,
        eventKind: input.eventKind,
        dedupeKey: input.dedupeKey,
        payload: input.payload,
        status: "pending",
        nextAttemptAt: now,
      })
      .onConflictDoNothing()
      .returning({ id: alertDeliveries.id });
    created += inserted.length;
  }
  return created;
}

function safeErrorCode(error: unknown): string {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string"
  ) {
    return error.code.slice(0, 120);
  }
  if (error instanceof Error && error.message) {
    return error.message.slice(0, 120);
  }
  return "alert-send-failed";
}

export function alertEmailEnvelope(from: string, recipients: string[]) {
  return {
    from,
    to: "undisclosed-recipients:;",
    bcc: recipients,
  };
}

async function sendEmailAlert(
  channel: typeof notificationChannels.$inferSelect,
  payload: AlertPayload,
): Promise<void> {
  const { db } = getDatabase();
  const memberIds = channel.emailMemberUserIds;
  if (memberIds.length === 0) {
    throw Object.assign(new Error("email-recipients-empty"), {
      code: "email-recipients-empty",
    });
  }
  const recipients = await db
    .select({
      email: users.email,
      userId: memberships.userId,
    })
    .from(memberships)
    .innerJoin(users, eq(memberships.userId, users.id))
    .where(eq(memberships.organizationId, channel.organizationId));
  const allowed = recipients.filter((row) => memberIds.includes(row.userId));
  if (allowed.length === 0) {
    throw Object.assign(new Error("email-recipients-missing"), {
      code: "email-recipients-missing",
    });
  }
  const from = process.env.SMTP_FROM ?? "no-reply@agency-monitor.local";
  await getSmtpTransporter().sendMail({
    ...alertEmailEnvelope(
      from,
      allowed.map((row) => row.email),
    ),
    subject: `[WebProbe] ${payload.summary}`,
    text: [
      payload.summary,
      "",
      payload.siteName ? `Site : ${payload.siteName}` : null,
      payload.siteUrl ? `URL : ${payload.siteUrl}` : null,
      `Événement : ${payload.event}`,
      `Horodatage : ${payload.occurredAt}`,
    ]
      .filter(Boolean)
      .join("\n"),
  });
}

async function sendChannelAlert(
  channel: typeof notificationChannels.$inferSelect,
  payload: AlertPayload,
): Promise<void> {
  if (channel.kind === "email") {
    await sendEmailAlert(channel, payload);
    return;
  }

  if (!channel.destinationCiphertext) {
    throw Object.assign(new Error("destination-missing"), {
      code: "destination-missing",
    });
  }
  const secret = getSecretEncryptionKey();
  const destination = decryptSecret(channel.destinationCiphertext, secret);
  const body =
    channel.kind === "slack"
      ? slackPayload(payload.summary)
      : channel.kind === "discord"
        ? discordPayload(payload.summary)
        : JSON.stringify(payload);

  const headers: Record<string, string> = {};
  if (channel.kind === "webhook") {
    if (!channel.hmacSecretCiphertext) {
      throw Object.assign(new Error("hmac-missing"), { code: "hmac-missing" });
    }
    const hmacSecret = decryptSecret(channel.hmacSecretCiphertext, secret);
    const timestamp = String(Math.floor(Date.now() / 1000));
    headers[WEBHOOK_TIMESTAMP_HEADER] = timestamp;
    headers[WEBHOOK_SIGNATURE_HEADER] =
      `sha256=${signWebhookBody(hmacSecret, timestamp, body)}`;
  }

  if (
    channel.kind !== "webhook" &&
    channel.kind !== "slack" &&
    channel.kind !== "discord"
  ) {
    throw Object.assign(new Error("channel-kind-invalid"), {
      code: "channel-kind-invalid",
    });
  }

  await postWebhookJson({
    url: destination,
    kind: channel.kind,
    body,
    headers,
  });
}

export async function dispatchDueAlertDeliveries(
  now = new Date(),
  batchSize = 25,
  leaseMs = 5 * 60_000,
): Promise<{ attempted: number; sent: number; failed: number }> {
  const { db } = getDatabase();
  const leaseUntil = new Date(now.getTime() + leaseMs);

  const claimed = await db.transaction(async (tx) => {
    const rows = await tx
      .select({
        delivery: alertDeliveries,
        channel: notificationChannels,
      })
      .from(alertDeliveries)
      .innerJoin(
        notificationChannels,
        eq(alertDeliveries.channelId, notificationChannels.id),
      )
      .where(
        and(
          eq(notificationChannels.enabled, true),
          or(
            and(
              eq(alertDeliveries.status, "pending"),
              lte(alertDeliveries.nextAttemptAt, now),
            ),
            and(
              eq(alertDeliveries.status, "sending"),
              isNotNull(alertDeliveries.leaseUntil),
              lte(alertDeliveries.leaseUntil, now),
            ),
          ),
        ),
      )
      .orderBy(
        asc(alertDeliveries.nextAttemptAt),
        asc(alertDeliveries.createdAt),
      )
      .limit(batchSize)
      .for("update", { of: alertDeliveries, skipLocked: true });

    const result: typeof rows = [];
    for (const row of rows) {
      const [updated] = await tx
        .update(alertDeliveries)
        .set({
          status: "sending",
          attemptCount: sql`${alertDeliveries.attemptCount} + 1`,
          leaseUntil,
          updatedAt: now,
        })
        .where(eq(alertDeliveries.id, row.delivery.id))
        .returning({ attemptCount: alertDeliveries.attemptCount });
      if (!updated) continue;
      result.push({
        ...row,
        delivery: { ...row.delivery, attemptCount: updated.attemptCount },
      });
    }
    return result;
  });

  let sent = 0;
  let failed = 0;
  for (const row of claimed) {
    if (!row.channel.enabled) {
      await db
        .update(alertDeliveries)
        .set({
          status: "failed",
          leaseUntil: null,
          lastErrorCode: "channel-disabled",
          updatedAt: new Date(),
        })
        .where(eq(alertDeliveries.id, row.delivery.id));
      failed += 1;
      continue;
    }
    try {
      await sendChannelAlert(row.channel, row.delivery.payload as AlertPayload);
      await db
        .update(alertDeliveries)
        .set({
          status: "sent",
          sentAt: new Date(),
          leaseUntil: null,
          lastErrorCode: null,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(alertDeliveries.id, row.delivery.id),
            eq(alertDeliveries.status, "sending"),
            eq(alertDeliveries.attemptCount, row.delivery.attemptCount),
          ),
        );
      sent += 1;
    } catch (error) {
      const terminal = row.delivery.attemptCount >= UPTIME_MAX_WEBHOOK_ATTEMPTS;
      await db
        .update(alertDeliveries)
        .set({
          status: terminal ? "failed" : "pending",
          nextAttemptAt: new Date(
            Date.now() + webhookRetryDelayMs(row.delivery.attemptCount),
          ),
          leaseUntil: null,
          lastErrorCode: safeErrorCode(error),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(alertDeliveries.id, row.delivery.id),
            eq(alertDeliveries.status, "sending"),
            eq(alertDeliveries.attemptCount, row.delivery.attemptCount),
          ),
        );
      failed += 1;
    }
  }

  return { attempted: claimed.length, sent, failed };
}

export function startAlertDeliveryCoordinator(options: {
  logger: Logger;
  intervalMs?: number;
}) {
  const intervalMs = options.intervalMs ?? 15_000;
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let current = Promise.resolve();

  const execute = async () => {
    try {
      const result = await dispatchDueAlertDeliveries();
      if (result.attempted > 0 || result.failed > 0) {
        options.logger.info(
          {
            alertsAttempted: result.attempted,
            alertsSent: result.sent,
            alertsFailed: result.failed,
          },
          "alert delivery coordinator tick",
        );
      }
    } catch (error) {
      options.logger.error(
        {
          errorName: error instanceof Error ? error.name : "UnknownError",
        },
        "alert delivery coordinator tick failed",
      );
    } finally {
      if (!stopped) {
        timer = setTimeout(() => {
          current = execute();
        }, intervalMs);
      }
    }
  };

  current = execute();
  return {
    async stop(): Promise<void> {
      stopped = true;
      if (timer) clearTimeout(timer);
      await current;
    },
  };
}

export async function enqueueScanScoreDropAlert(input: {
  organizationId: string;
  siteId: string;
  scanId: string;
  previousFindingCount: number;
  currentFindingCount: number;
}): Promise<void> {
  if (input.currentFindingCount <= input.previousFindingCount) return;
  const { db } = getDatabase();
  const [site] = await db
    .select({ name: sites.name, canonicalUrl: sites.canonicalUrl })
    .from(sites)
    .where(
      and(
        eq(sites.id, input.siteId),
        eq(sites.organizationId, input.organizationId),
      ),
    )
    .limit(1);
  if (!site) return;
  const [monitor] = await db
    .select({
      mutedUntil: uptimeMonitors.mutedUntil,
      maintenanceUntil: uptimeMonitors.maintenanceUntil,
    })
    .from(uptimeMonitors)
    .where(eq(uptimeMonitors.siteId, input.siteId))
    .limit(1);
  if (
    monitor &&
    isAlertSuppressed(new Date(), monitor.mutedUntil, monitor.maintenanceUntil)
  ) {
    return;
  }
  await enqueueAlertDeliveries({
    organizationId: input.organizationId,
    siteId: input.siteId,
    eventKind: "scan-score-drop",
    dedupeKey: `scan-score-drop:${input.scanId}`,
    payload: {
      event: "scan-score-drop",
      occurredAt: new Date().toISOString(),
      organizationId: input.organizationId,
      siteId: input.siteId,
      siteName: site.name,
      siteUrl: site.canonicalUrl,
      summary: `Le nombre de constats a augmenté sur ${site.name} (${input.previousFindingCount} → ${input.currentFindingCount}).`,
      details: {
        previousFindingCount: input.previousFindingCount,
        currentFindingCount: input.currentFindingCount,
        scanId: input.scanId,
      },
    },
  });
}
