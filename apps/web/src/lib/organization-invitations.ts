import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import {
  memberships,
  organizationInvitations,
  organizations,
  users,
} from "@agency-saas/db";
import {
  MembershipIdSchema,
  OrganizationInvitationIdSchema,
  OrganizationInviteEmailSchema,
  OrganizationReadSchema,
  OrganizationRoleSchema,
  type OrganizationRole,
} from "@agency-saas/contracts";
import { and, asc, eq, gt, isNull, lte, sql } from "drizzle-orm";
import { db } from "./database";
import { sendOrganizationInvitationEmail } from "./email";
import { recordOrganizationAudit } from "./organization-audit";
import {
  canAssignOrganizationRole,
  canManageMembershipTarget,
  canManageOrganization,
  organizationRoleLabel,
} from "./organization-permissions";
import {
  OrganizationAccessError,
  requireOrganizationAccess,
} from "./organization-site-service";
import { getOrganizationSeatLimit } from "./organization-seats";
import { isProtectedOwnerAccount } from "./owner-account-guard";
import { incrementWindowCounter } from "./valkey";

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SEND_WINDOW_SECONDS = 15 * 60;
const SEND_MAX = 10;
const RESEND_WINDOW_SECONDS = 15 * 60;
const RESEND_MAX = 3;
const REVOKE_WINDOW_SECONDS = 15 * 60;
const REVOKE_MAX = 10;
const ACCEPT_WINDOW_SECONDS = 15 * 60;
const ACCEPT_MAX = 10;

export class OrganizationInvitationError extends Error {
  constructor(
    message: string,
    readonly code:
      | "forbidden"
      | "invalid"
      | "already-member"
      | "already-invited"
      | "seat-limit"
      | "rate-limited"
      | "unavailable"
      | "owner-org-protected"
      | "last-owner"
      | "owner-protected"
      | "not-found",
  ) {
    super(message);
    this.name = "OrganizationInvitationError";
  }
}

export function hashInvitationToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

function hashesEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  if (leftBuffer.length !== rightBuffer.length) return false;
  return timingSafeEqual(leftBuffer, rightBuffer);
}

function newInvitationToken(): string {
  return randomBytes(32).toString("base64url");
}

function invitationBaseUrl(): string {
  return (
    process.env.BETTER_AUTH_URL?.trim() ||
    process.env.REPORT_PUBLIC_BASE_URL?.trim() ||
    "http://localhost:3000"
  );
}

export function invitationAcceptUrl(token: string): string {
  const url = new URL("/invitations/accepter", invitationBaseUrl());
  url.searchParams.set("jeton", token);
  return url.toString();
}

function normalizeOrganizationId(organizationId: string): string {
  return organizationId.trim().toLowerCase();
}

function isProtectedOwnerOrganization(organizationId: string): boolean {
  const ownerOrganizationId =
    process.env.WEBPROBE_OWNER_ORGANIZATION_ID?.trim().toLowerCase();
  return Boolean(
    ownerOrganizationId &&
      normalizeOrganizationId(organizationId) === ownerOrganizationId,
  );
}

async function lockOrganization(
  tx: Pick<typeof db, "execute">,
  organizationId: string,
): Promise<void> {
  const normalized = normalizeOrganizationId(organizationId);
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtext(${normalized})::bigint)`,
  );
}

async function requireRateLimit(
  key: string,
  windowSeconds: number,
  max: number,
): Promise<void> {
  const count = await incrementWindowCounter(key, windowSeconds);
  if (count === null) {
    throw new OrganizationInvitationError(
      "Invitation rate limiter unavailable",
      "unavailable",
    );
  }
  if (count > max) {
    throw new OrganizationInvitationError(
      "Invitation rate limited",
      "rate-limited",
    );
  }
}

async function countOccupiedSeats(
  tx: Pick<typeof db, "select">,
  organizationId: string,
  now: Date,
): Promise<number> {
  const [members] = await tx
    .select({ count: sql<number>`count(*)::int` })
    .from(memberships)
    .where(eq(memberships.organizationId, organizationId));
  const [pending] = await tx
    .select({ count: sql<number>`count(*)::int` })
    .from(organizationInvitations)
    .where(
      and(
        eq(organizationInvitations.organizationId, organizationId),
        isNull(organizationInvitations.acceptedAt),
        isNull(organizationInvitations.revokedAt),
        gt(organizationInvitations.expiresAt, now),
      ),
    );
  return (members?.count ?? 0) + (pending?.count ?? 0);
}

async function assertSeatAvailable(
  tx: Pick<typeof db, "select">,
  organizationId: string,
  now: Date,
  extra: number,
): Promise<void> {
  const limit = await getOrganizationSeatLimit(organizationId);
  const occupied = await countOccupiedSeats(tx, organizationId, now);
  if (occupied + extra > limit) {
    throw new OrganizationInvitationError(
      "Organization seat limit reached",
      "seat-limit",
    );
  }
}

async function countOwners(
  tx: Pick<typeof db, "select">,
  organizationId: string,
): Promise<number> {
  const [row] = await tx
    .select({ count: sql<number>`count(*)::int` })
    .from(memberships)
    .where(
      and(
        eq(memberships.organizationId, organizationId),
        eq(memberships.role, "owner"),
      ),
    );
  return row?.count ?? 0;
}

function pendingInvitationFilter(now: Date) {
  return and(
    isNull(organizationInvitations.acceptedAt),
    isNull(organizationInvitations.revokedAt),
    gt(organizationInvitations.expiresAt, now),
  );
}

export async function listOrganizationTeam(
  userId: string,
  organizationId: string,
) {
  const access = await requireOrganizationAccess(userId, organizationId);
  const now = new Date();
  const members = await db
    .select({
      membershipId: memberships.id,
      userId: users.id,
      email: users.email,
      displayName: users.displayName,
      role: memberships.role,
      joinedAt: memberships.createdAt,
    })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(eq(memberships.organizationId, organizationId))
    .orderBy(asc(memberships.createdAt));

  const invitations = canManageOrganization(access.role)
    ? await db
        .select({
          id: organizationInvitations.id,
          email: organizationInvitations.email,
          role: organizationInvitations.role,
          expiresAt: organizationInvitations.expiresAt,
          lastSentAt: organizationInvitations.lastSentAt,
          createdAt: organizationInvitations.createdAt,
        })
        .from(organizationInvitations)
        .where(
          and(
            eq(organizationInvitations.organizationId, organizationId),
            pendingInvitationFilter(now),
          ),
        )
        .orderBy(asc(organizationInvitations.createdAt))
    : [];

  const [seatLimit, occupiedSeats] = await Promise.all([
    getOrganizationSeatLimit(organizationId),
    countOccupiedSeats(db, organizationId, now),
  ]);

  return {
    access,
    members,
    invitations,
    seats: { used: occupiedSeats, limit: seatLimit },
  };
}

export async function inviteOrganizationMember(input: {
  actorUserId: string;
  organizationId: string;
  email: string;
  role: string;
}): Promise<void> {
  if (
    !OrganizationReadSchema.shape.id.safeParse(input.organizationId).success
  ) {
    throw new OrganizationAccessError();
  }
  const email = OrganizationInviteEmailSchema.parse(input.email);
  const role = OrganizationRoleSchema.parse(input.role);
  const access = await requireOrganizationAccess(
    input.actorUserId,
    input.organizationId,
  );
  if (!canManageOrganization(access.role)) {
    await recordOrganizationAudit({
      organizationId: input.organizationId,
      eventType: "invite",
      actorUserId: input.actorUserId,
      subject: email,
      result: "refused",
    });
    throw new OrganizationInvitationError("Invite forbidden", "forbidden");
  }
  if (!canAssignOrganizationRole(access.role, role)) {
    await recordOrganizationAudit({
      organizationId: input.organizationId,
      eventType: "invite",
      actorUserId: input.actorUserId,
      subject: email,
      result: "refused",
    });
    throw new OrganizationInvitationError("Invite forbidden", "forbidden");
  }
  if (isProtectedOwnerOrganization(input.organizationId)) {
    await recordOrganizationAudit({
      organizationId: input.organizationId,
      eventType: "invite",
      actorUserId: input.actorUserId,
      subject: email,
      result: "refused",
    });
    throw new OrganizationInvitationError(
      "Owner organization cannot receive members",
      "owner-org-protected",
    );
  }

  await requireRateLimit(
    `org-invite:send:${input.actorUserId}`,
    SEND_WINDOW_SECONDS,
    SEND_MAX,
  );

  const token = newInvitationToken();
  const tokenHash = hashInvitationToken(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + INVITE_TTL_MS);

  try {
    await db.transaction(async (tx) => {
      await lockOrganization(tx, input.organizationId);

      const [existingMember] = await tx
        .select({ id: memberships.id })
        .from(memberships)
        .innerJoin(users, eq(users.id, memberships.userId))
        .where(
          and(
            eq(memberships.organizationId, input.organizationId),
            eq(users.email, email),
          ),
        )
        .limit(1);
      if (existingMember) {
        throw new OrganizationInvitationError(
          "Already a member",
          "already-member",
        );
      }

      await tx
        .update(organizationInvitations)
        .set({ revokedAt: now })
        .where(
          and(
            eq(organizationInvitations.organizationId, input.organizationId),
            eq(organizationInvitations.email, email),
            isNull(organizationInvitations.acceptedAt),
            isNull(organizationInvitations.revokedAt),
            lte(organizationInvitations.expiresAt, now),
          ),
        );

      const [pending] = await tx
        .select({ id: organizationInvitations.id })
        .from(organizationInvitations)
        .where(
          and(
            eq(organizationInvitations.organizationId, input.organizationId),
            eq(organizationInvitations.email, email),
            pendingInvitationFilter(now),
          ),
        )
        .limit(1);
      if (pending) {
        throw new OrganizationInvitationError(
          "Invitation already pending",
          "already-invited",
        );
      }

      await assertSeatAvailable(tx, input.organizationId, now, 1);

      await tx.insert(organizationInvitations).values({
        organizationId: input.organizationId,
        email,
        role,
        tokenHash,
        invitedByUserId: input.actorUserId,
        expiresAt,
        lastSentAt: now,
      });
    });
  } catch (error) {
    await recordOrganizationAudit({
      organizationId: input.organizationId,
      eventType: "invite",
      actorUserId: input.actorUserId,
      subject: email,
      result:
        error instanceof OrganizationInvitationError ? "refused" : "failed",
    });
    throw error;
  }

  try {
    await sendOrganizationInvitationEmail({
      email,
      organizationName: access.organizationName,
      roleLabel: organizationRoleLabel(role),
      acceptUrl: invitationAcceptUrl(token),
      expiresAt,
    });
  } catch (error) {
    await recordOrganizationAudit({
      organizationId: input.organizationId,
      eventType: "invite",
      actorUserId: input.actorUserId,
      subject: email,
      result: "failed",
    });
    throw error;
  }

  await recordOrganizationAudit({
    organizationId: input.organizationId,
    eventType: "invite",
    actorUserId: input.actorUserId,
    subject: email,
    result: "success",
  });
}

export async function resendOrganizationInvitation(input: {
  actorUserId: string;
  organizationId: string;
  invitationId: string;
}): Promise<void> {
  if (
    !OrganizationReadSchema.shape.id.safeParse(input.organizationId).success ||
    !OrganizationInvitationIdSchema.safeParse(input.invitationId).success
  ) {
    throw new OrganizationInvitationError("Invitation not found", "not-found");
  }
  const access = await requireOrganizationAccess(
    input.actorUserId,
    input.organizationId,
  );
  if (!canManageOrganization(access.role)) {
    throw new OrganizationInvitationError("Invite forbidden", "forbidden");
  }

  await requireRateLimit(
    `org-invite:resend:${input.invitationId}`,
    RESEND_WINDOW_SECONDS,
    RESEND_MAX,
  );

  const token = newInvitationToken();
  const tokenHash = hashInvitationToken(token);

  const invitation = await db.transaction(async (tx) => {
    await lockOrganization(tx, input.organizationId);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + INVITE_TTL_MS);
    const [row] = await tx
      .select()
      .from(organizationInvitations)
      .where(
        and(
          eq(organizationInvitations.id, input.invitationId),
          eq(organizationInvitations.organizationId, input.organizationId),
        ),
      )
      .for("update")
      .limit(1);
    if (
      !row ||
      row.acceptedAt ||
      row.revokedAt ||
      row.expiresAt.getTime() <= now.getTime()
    ) {
      throw new OrganizationInvitationError(
        "Invitation not found",
        "not-found",
      );
    }
    await tx
      .update(organizationInvitations)
      .set({
        tokenHash,
        expiresAt,
        lastSentAt: now,
      })
      .where(eq(organizationInvitations.id, row.id));
    return { ...row, resentExpiresAt: expiresAt };
  });

  try {
    await sendOrganizationInvitationEmail({
      email: invitation.email,
      organizationName: access.organizationName,
      roleLabel: organizationRoleLabel(invitation.role),
      acceptUrl: invitationAcceptUrl(token),
      expiresAt: invitation.resentExpiresAt,
    });
  } catch (error) {
    await recordOrganizationAudit({
      organizationId: input.organizationId,
      eventType: "resend",
      actorUserId: input.actorUserId,
      subject: invitation.email,
      result: "failed",
    });
    throw error;
  }

  await recordOrganizationAudit({
    organizationId: input.organizationId,
    eventType: "resend",
    actorUserId: input.actorUserId,
    subject: invitation.email,
    result: "success",
  });
}

export async function revokeOrganizationInvitation(input: {
  actorUserId: string;
  organizationId: string;
  invitationId: string;
}): Promise<void> {
  if (
    !OrganizationReadSchema.shape.id.safeParse(input.organizationId).success ||
    !OrganizationInvitationIdSchema.safeParse(input.invitationId).success
  ) {
    throw new OrganizationInvitationError("Invitation not found", "not-found");
  }
  const access = await requireOrganizationAccess(
    input.actorUserId,
    input.organizationId,
  );
  if (!canManageOrganization(access.role)) {
    await recordOrganizationAudit({
      organizationId: input.organizationId,
      eventType: "revoke",
      actorUserId: input.actorUserId,
      result: "refused",
    });
    throw new OrganizationInvitationError("Invite forbidden", "forbidden");
  }

  await requireRateLimit(
    `org-invite:revoke:${input.actorUserId}`,
    REVOKE_WINDOW_SECONDS,
    REVOKE_MAX,
  );

  const revoked = await db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(organizationInvitations)
      .where(
        and(
          eq(organizationInvitations.id, input.invitationId),
          eq(organizationInvitations.organizationId, input.organizationId),
        ),
      )
      .for("update")
      .limit(1);
    if (!row || row.acceptedAt || row.revokedAt) {
      return null;
    }
    await tx
      .update(organizationInvitations)
      .set({ revokedAt: new Date() })
      .where(eq(organizationInvitations.id, row.id));
    return row;
  });

  if (!revoked) {
    throw new OrganizationInvitationError("Invitation not found", "not-found");
  }

  await recordOrganizationAudit({
    organizationId: input.organizationId,
    eventType: "revoke",
    actorUserId: input.actorUserId,
    subject: revoked.email,
    result: "success",
  });
}

async function consumeInvitation(input: {
  userId: string;
  userEmail: string;
  invitationId?: string;
  token?: string;
}): Promise<{ organizationId: string }> {
  await requireRateLimit(
    `org-invite:accept:${input.userId}`,
    ACCEPT_WINDOW_SECONDS,
    ACCEPT_MAX,
  );

  const email = input.userEmail.trim().toLowerCase();
  const now = new Date();
  const tokenHash = input.token ? hashInvitationToken(input.token) : null;

  const accepted = await db.transaction(async (tx) => {
    const filters = [
      isNull(organizationInvitations.acceptedAt),
      isNull(organizationInvitations.revokedAt),
    ];
    if (input.invitationId) {
      filters.push(eq(organizationInvitations.id, input.invitationId));
    } else if (tokenHash) {
      filters.push(eq(organizationInvitations.tokenHash, tokenHash));
    } else {
      throw new OrganizationInvitationError("Invalid invitation", "invalid");
    }

    const [row] = await tx
      .select()
      .from(organizationInvitations)
      .where(and(...filters))
      .for("update")
      .limit(1);

    if (
      !row ||
      row.expiresAt.getTime() <= now.getTime() ||
      (tokenHash && !hashesEqual(row.tokenHash, tokenHash)) ||
      row.email !== email
    ) {
      throw new OrganizationInvitationError("Invalid invitation", "invalid");
    }

    await lockOrganization(tx, row.organizationId);

    if (isProtectedOwnerOrganization(row.organizationId)) {
      throw new OrganizationInvitationError("Invalid invitation", "invalid");
    }

    const [existing] = await tx
      .select({ id: memberships.id })
      .from(memberships)
      .where(
        and(
          eq(memberships.organizationId, row.organizationId),
          eq(memberships.userId, input.userId),
        ),
      )
      .limit(1);

    if (!existing) {
      await assertSeatAvailable(tx, row.organizationId, now, 0);
      await tx.insert(memberships).values({
        organizationId: row.organizationId,
        userId: input.userId,
        role: row.role,
      });
    }

    await tx
      .update(organizationInvitations)
      .set({ acceptedAt: now })
      .where(eq(organizationInvitations.id, row.id));

    return row;
  });

  await recordOrganizationAudit({
    organizationId: accepted.organizationId,
    eventType: "accept",
    actorUserId: input.userId,
    subject: email,
    result: "success",
  });

  return { organizationId: accepted.organizationId };
}

export async function acceptOrganizationInvitationByToken(input: {
  userId: string;
  userEmail: string;
  token: string;
}): Promise<{ organizationId: string }> {
  const token = input.token.trim();
  if (!token || token.length > 128) {
    throw new OrganizationInvitationError("Invalid invitation", "invalid");
  }
  try {
    return await consumeInvitation({
      userId: input.userId,
      userEmail: input.userEmail,
      token,
    });
  } catch (error) {
    if (
      error instanceof OrganizationInvitationError &&
      error.code !== "rate-limited" &&
      error.code !== "unavailable"
    ) {
      throw new OrganizationInvitationError("Invalid invitation", "invalid");
    }
    throw error;
  }
}

export async function acceptOrganizationInvitationById(input: {
  userId: string;
  userEmail: string;
  invitationId: string;
}): Promise<{ organizationId: string }> {
  if (!OrganizationInvitationIdSchema.safeParse(input.invitationId).success) {
    throw new OrganizationInvitationError("Invalid invitation", "invalid");
  }
  return consumeInvitation({
    userId: input.userId,
    userEmail: input.userEmail,
    invitationId: input.invitationId,
  });
}

export async function listPendingInvitationsForEmail(email: string) {
  const normalized = email.trim().toLowerCase();
  const now = new Date();
  return db
    .select({
      id: organizationInvitations.id,
      organizationId: organizations.id,
      organizationName: organizations.name,
      role: organizationInvitations.role,
      expiresAt: organizationInvitations.expiresAt,
    })
    .from(organizationInvitations)
    .innerJoin(
      organizations,
      eq(organizations.id, organizationInvitations.organizationId),
    )
    .where(
      and(
        eq(organizationInvitations.email, normalized),
        pendingInvitationFilter(now),
      ),
    )
    .orderBy(asc(organizationInvitations.createdAt));
}

export async function changeOrganizationMemberRole(input: {
  actorUserId: string;
  organizationId: string;
  membershipId: string;
  role: string;
}): Promise<void> {
  if (
    !OrganizationReadSchema.shape.id.safeParse(input.organizationId).success ||
    !MembershipIdSchema.safeParse(input.membershipId).success
  ) {
    throw new OrganizationInvitationError("Member not found", "not-found");
  }
  const role = OrganizationRoleSchema.parse(input.role);
  const access = await requireOrganizationAccess(
    input.actorUserId,
    input.organizationId,
  );
  if (!canManageOrganization(access.role)) {
    throw new OrganizationInvitationError("Role change forbidden", "forbidden");
  }

  try {
    await db.transaction(async (tx) => {
      await lockOrganization(tx, input.organizationId);
      const [target] = await tx
        .select()
        .from(memberships)
        .where(
          and(
            eq(memberships.id, input.membershipId),
            eq(memberships.organizationId, input.organizationId),
          ),
        )
        .for("update")
        .limit(1);
      if (!target) {
        throw new OrganizationInvitationError("Member not found", "not-found");
      }
      if (!canManageMembershipTarget(access.role, target.role)) {
        throw new OrganizationInvitationError(
          "Role change forbidden",
          "forbidden",
        );
      }
      if (!canAssignOrganizationRole(access.role, role)) {
        throw new OrganizationInvitationError(
          "Role change forbidden",
          "forbidden",
        );
      }
      if (
        isProtectedOwnerAccount(target.userId, [input.organizationId]) &&
        role !== "owner"
      ) {
        throw new OrganizationInvitationError(
          "Owner account is protected",
          "owner-protected",
        );
      }
      if (target.role === "owner" && role !== "owner") {
        const owners = await countOwners(tx, input.organizationId);
        if (owners <= 1) {
          throw new OrganizationInvitationError(
            "Cannot demote the last owner",
            "last-owner",
          );
        }
      }
      await tx
        .update(memberships)
        .set({ role })
        .where(eq(memberships.id, target.id));
    });
  } catch (error) {
    await recordOrganizationAudit({
      organizationId: input.organizationId,
      eventType: "role_change",
      actorUserId: input.actorUserId,
      subject: input.membershipId,
      result:
        error instanceof OrganizationInvitationError ? "refused" : "failed",
    });
    throw error;
  }

  await recordOrganizationAudit({
    organizationId: input.organizationId,
    eventType: "role_change",
    actorUserId: input.actorUserId,
    subject: input.membershipId,
    result: "success",
  });
}

export async function removeOrganizationMember(input: {
  actorUserId: string;
  organizationId: string;
  membershipId: string;
}): Promise<void> {
  if (
    !OrganizationReadSchema.shape.id.safeParse(input.organizationId).success ||
    !MembershipIdSchema.safeParse(input.membershipId).success
  ) {
    throw new OrganizationInvitationError("Member not found", "not-found");
  }
  const access = await requireOrganizationAccess(
    input.actorUserId,
    input.organizationId,
  );

  try {
    await db.transaction(async (tx) => {
      await lockOrganization(tx, input.organizationId);
      const [target] = await tx
        .select()
        .from(memberships)
        .where(
          and(
            eq(memberships.id, input.membershipId),
            eq(memberships.organizationId, input.organizationId),
          ),
        )
        .for("update")
        .limit(1);
      if (!target) {
        throw new OrganizationInvitationError("Member not found", "not-found");
      }

      const removingSelf = target.userId === input.actorUserId;
      if (!removingSelf && !canManageOrganization(access.role)) {
        throw new OrganizationInvitationError("Remove forbidden", "forbidden");
      }
      if (
        !removingSelf &&
        !canManageMembershipTarget(access.role, target.role)
      ) {
        throw new OrganizationInvitationError("Remove forbidden", "forbidden");
      }
      if (isProtectedOwnerAccount(target.userId, [input.organizationId])) {
        throw new OrganizationInvitationError(
          "Owner account is protected",
          "owner-protected",
        );
      }
      if (target.role === "owner") {
        const owners = await countOwners(tx, input.organizationId);
        if (owners <= 1) {
          throw new OrganizationInvitationError(
            "Cannot remove the last owner",
            "last-owner",
          );
        }
      }
      await tx.delete(memberships).where(eq(memberships.id, target.id));
    });
  } catch (error) {
    await recordOrganizationAudit({
      organizationId: input.organizationId,
      eventType: "remove",
      actorUserId: input.actorUserId,
      subject: input.membershipId,
      result:
        error instanceof OrganizationInvitationError ? "refused" : "failed",
    });
    throw error;
  }

  await recordOrganizationAudit({
    organizationId: input.organizationId,
    eventType: "remove",
    actorUserId: input.actorUserId,
    subject: input.membershipId,
    result: "success",
  });
}

export type { OrganizationRole };
