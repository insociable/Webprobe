import { randomBytes } from "node:crypto";
import {
  NotificationChannelCreateSchema,
  type NotificationChannelCreate,
} from "@agency-saas/contracts";
import {
  alertDeliveries,
  memberships,
  notificationChannels,
  users,
} from "@agency-saas/db";
import {
  assertPublicHttpUrl,
  encryptSecret,
  getSecretEncryptionKey,
  isOfficialDiscordWebhookUrl,
  isOfficialSlackWebhookUrl,
  maskSecretHint,
} from "@agency-saas/security";
import { and, asc, eq, gte, inArray } from "drizzle-orm";
import { db } from "./database";
import {
  canManageOrganization,
  OrganizationAccessError,
  requireOrganizationAccess,
} from "./organization-site-service";

export class NotificationChannelError extends Error {
  constructor(
    message: string,
    readonly code:
      | "invalid-destination"
      | "invalid-members"
      | "not-found"
      | "limit"
      | "rate-limit",
  ) {
    super(message);
    this.name = "NotificationChannelError";
  }
}

const CHANNEL_LIMIT = 10;

async function validateDestination(
  kind: NotificationChannelCreate["kind"],
  destinationUrl: string | undefined,
): Promise<string | null> {
  if (kind === "email") return null;
  if (!destinationUrl) {
    throw new NotificationChannelError(
      "Destination URL is required",
      "invalid-destination",
    );
  }
  if (kind === "slack" && !isOfficialSlackWebhookUrl(destinationUrl)) {
    throw new NotificationChannelError(
      "Slack webhook host is invalid",
      "invalid-destination",
    );
  }
  if (kind === "discord" && !isOfficialDiscordWebhookUrl(destinationUrl)) {
    throw new NotificationChannelError(
      "Discord webhook host is invalid",
      "invalid-destination",
    );
  }
  if (kind === "webhook") {
    const url = new URL(destinationUrl);
    if (url.protocol !== "https:") {
      throw new NotificationChannelError(
        "Webhook URL must use HTTPS",
        "invalid-destination",
      );
    }
  }
  try {
    await assertPublicHttpUrl(destinationUrl);
  } catch {
    throw new NotificationChannelError(
      "Destination is not a public URL",
      "invalid-destination",
    );
  }
  return destinationUrl;
}

export async function listNotificationChannels(
  userId: string,
  organizationId: string,
) {
  const access = await requireOrganizationAccess(userId, organizationId);
  const channels = await db
    .select({
      id: notificationChannels.id,
      kind: notificationChannels.kind,
      name: notificationChannels.name,
      enabled: notificationChannels.enabled,
      destinationHint: notificationChannels.destinationHint,
      emailMemberUserIds: notificationChannels.emailMemberUserIds,
      alertIncidentOpen: notificationChannels.alertIncidentOpen,
      alertIncidentClose: notificationChannels.alertIncidentClose,
      alertTlsExpiry: notificationChannels.alertTlsExpiry,
      alertScanScoreDrop: notificationChannels.alertScanScoreDrop,
      createdAt: notificationChannels.createdAt,
    })
    .from(notificationChannels)
    .where(eq(notificationChannels.organizationId, organizationId))
    .orderBy(asc(notificationChannels.createdAt));

  const members = await db
    .select({
      userId: memberships.userId,
      email: users.email,
      displayName: users.displayName,
      role: memberships.role,
    })
    .from(memberships)
    .innerJoin(users, eq(memberships.userId, users.id))
    .where(eq(memberships.organizationId, organizationId))
    .orderBy(asc(users.email));

  return { access, channels, members };
}

export async function createNotificationChannel(
  userId: string,
  organizationId: string,
  input: NotificationChannelCreate,
) {
  const access = await requireOrganizationAccess(userId, organizationId);
  if (!canManageOrganization(access.role)) {
    throw new OrganizationAccessError(
      "Only organization owners and admins can manage notification channels",
    );
  }
  const data = NotificationChannelCreateSchema.parse(input);
  const existing = await db
    .select({ id: notificationChannels.id })
    .from(notificationChannels)
    .where(eq(notificationChannels.organizationId, organizationId));
  if (existing.length >= CHANNEL_LIMIT) {
    throw new NotificationChannelError("Channel limit reached", "limit");
  }

  const destination = await validateDestination(data.kind, data.destinationUrl);
  const memberIds = data.emailMemberUserIds ?? [];
  if (data.kind === "email") {
    if (memberIds.length === 0) {
      throw new NotificationChannelError(
        "Choose at least one member",
        "invalid-members",
      );
    }
    const members = await db
      .select({ userId: memberships.userId })
      .from(memberships)
      .where(
        and(
          eq(memberships.organizationId, organizationId),
          inArray(memberships.userId, memberIds),
        ),
      );
    if (members.length !== memberIds.length) {
      throw new NotificationChannelError(
        "Unknown organization member",
        "invalid-members",
      );
    }
  }

  const encryptionKey = getSecretEncryptionKey();
  const hmacSecret =
    data.kind === "webhook" ? randomBytes(32).toString("base64url") : null;

  const [created] = await db
    .insert(notificationChannels)
    .values({
      organizationId,
      kind: data.kind,
      name: data.name,
      destinationCiphertext: destination
        ? encryptSecret(destination, encryptionKey)
        : null,
      destinationHint: destination ? maskSecretHint(destination) : null,
      hmacSecretCiphertext: hmacSecret
        ? encryptSecret(hmacSecret, encryptionKey)
        : null,
      emailMemberUserIds: data.kind === "email" ? memberIds : [],
      alertIncidentOpen: data.alertIncidentOpen,
      alertIncidentClose: data.alertIncidentClose,
      alertTlsExpiry: data.alertTlsExpiry,
      alertScanScoreDrop: data.alertScanScoreDrop,
    })
    .returning({
      id: notificationChannels.id,
      destinationHint: notificationChannels.destinationHint,
    });

  return {
    channel: created,
    hmacSecretOnce: hmacSecret,
  };
}

export async function deleteNotificationChannel(
  userId: string,
  organizationId: string,
  channelId: string,
) {
  const access = await requireOrganizationAccess(userId, organizationId);
  if (!canManageOrganization(access.role)) {
    throw new OrganizationAccessError(
      "Only organization owners and admins can manage notification channels",
    );
  }
  const deleted = await db
    .delete(notificationChannels)
    .where(
      and(
        eq(notificationChannels.id, channelId),
        eq(notificationChannels.organizationId, organizationId),
      ),
    )
    .returning({ id: notificationChannels.id });
  if (deleted.length !== 1) {
    throw new NotificationChannelError("Channel not found", "not-found");
  }
}

export async function enqueueChannelTest(
  userId: string,
  organizationId: string,
  channelId: string,
) {
  const access = await requireOrganizationAccess(userId, organizationId);
  if (!canManageOrganization(access.role)) {
    throw new OrganizationAccessError(
      "Only organization owners and admins can manage notification channels",
    );
  }
  const [channel] = await db
    .select({ id: notificationChannels.id })
    .from(notificationChannels)
    .where(
      and(
        eq(notificationChannels.id, channelId),
        eq(notificationChannels.organizationId, organizationId),
      ),
    )
    .limit(1);
  if (!channel) {
    throw new NotificationChannelError("Channel not found", "not-found");
  }

  const recent = await db
    .select({ id: alertDeliveries.id })
    .from(alertDeliveries)
    .where(
      and(
        eq(alertDeliveries.channelId, channelId),
        eq(alertDeliveries.eventKind, "test"),
        gte(alertDeliveries.createdAt, new Date(Date.now() - 60_000)),
      ),
    )
    .limit(1);
  if (recent.length > 0) {
    throw new NotificationChannelError(
      "Test already sent recently",
      "rate-limit",
    );
  }

  await db.insert(alertDeliveries).values({
    organizationId,
    siteId: null,
    channelId,
    eventKind: "test",
    dedupeKey: `test:${channelId}:${Date.now()}`,
    payload: {
      event: "test",
      occurredAt: new Date().toISOString(),
      organizationId,
      siteId: null,
      siteName: null,
      siteUrl: null,
      summary: "Notification de test WebProbe.",
    },
  });
}
