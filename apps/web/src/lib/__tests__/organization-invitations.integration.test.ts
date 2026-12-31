import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  memberships,
  organizationInvitations,
  organizations,
  users,
} from "@agency-saas/db";
import { eq } from "drizzle-orm";

const mocks = vi.hoisted(() => ({
  sendOrganizationInvitationEmail: vi.fn(),
}));

vi.mock("../email", () => ({
  sendOrganizationInvitationEmail: mocks.sendOrganizationInvitationEmail,
  sendAuthOtpEmail: vi.fn(),
  sendAccountDeletionOtpEmail: vi.fn(),
}));

import { db } from "../database";
import {
  acceptOrganizationInvitationById,
  acceptOrganizationInvitationByToken,
  changeOrganizationMemberRole,
  hashInvitationToken,
  inviteOrganizationMember,
  listOrganizationTeam,
  OrganizationInvitationError,
  removeOrganizationMember,
  resendOrganizationInvitation,
  revokeOrganizationInvitation,
} from "../organization-invitations";
import { OrganizationAccessError } from "../organization-site-service";

const describeIntegration =
  process.env.RUN_DB_INTEGRATION === "1" &&
  process.env.RUN_REDIS_INTEGRATION === "1"
    ? describe
    : describe.skip;

afterEach(() => {
  mocks.sendOrganizationInvitationEmail.mockReset();
  vi.unstubAllEnvs();
});

async function seedOrg() {
  const ownerId = randomUUID();
  const memberId = randomUUID();
  const outsiderId = randomUUID();
  const organizationId = randomUUID();
  const otherOrganizationId = randomUUID();
  await db.insert(users).values([
    {
      id: ownerId,
      email: `owner-${ownerId}@example.invalid`,
      displayName: "Owner",
      emailVerified: true,
    },
    {
      id: memberId,
      email: `member-${memberId}@example.invalid`,
      displayName: "Member",
      emailVerified: true,
    },
    {
      id: outsiderId,
      email: `outsider-${outsiderId}@example.invalid`,
      displayName: "Outsider",
      emailVerified: true,
    },
  ]);
  await db.insert(organizations).values([
    { id: organizationId, name: "Invite Org" },
    { id: otherOrganizationId, name: "Other Org" },
  ]);
  await db.insert(memberships).values([
    { organizationId, userId: ownerId, role: "owner" },
    { organizationId, userId: memberId, role: "member" },
    {
      organizationId: otherOrganizationId,
      userId: outsiderId,
      role: "owner",
    },
  ]);
  return { ownerId, memberId, outsiderId, organizationId, otherOrganizationId };
}

function tokenFromLastEmail(): string {
  const acceptUrl = mocks.sendOrganizationInvitationEmail.mock.calls.at(-1)?.[0]
    ?.acceptUrl as string;
  const token = new URL(acceptUrl).searchParams.get("jeton");
  if (!token) throw new Error("missing invitation token");
  return token;
}

describeIntegration("organization invitations", () => {
  it("lets owners invite, rejects members, and isolates organizations", async () => {
    const fixture = await seedOrg();
    mocks.sendOrganizationInvitationEmail.mockResolvedValue(undefined);
    const invitee = `invitee-${randomUUID()}@example.invalid`;

    await expect(
      inviteOrganizationMember({
        actorUserId: fixture.memberId,
        organizationId: fixture.organizationId,
        email: invitee,
        role: "member",
      }),
    ).rejects.toMatchObject({ code: "forbidden" });

    await expect(
      listOrganizationTeam(fixture.outsiderId, fixture.organizationId),
    ).rejects.toBeInstanceOf(OrganizationAccessError);

    await inviteOrganizationMember({
      actorUserId: fixture.ownerId,
      organizationId: fixture.organizationId,
      email: invitee,
      role: "member",
    });
    expect(mocks.sendOrganizationInvitationEmail).toHaveBeenCalledTimes(1);
    const token = tokenFromLastEmail();
    const [stored] = await db
      .select()
      .from(organizationInvitations)
      .where(
        eq(organizationInvitations.organizationId, fixture.organizationId),
      );
    expect(stored?.tokenHash).toBe(hashInvitationToken(token));
    expect(stored?.tokenHash).not.toBe(token);
  });

  it("accepts a valid token for a new user and rejects expired, revoked and reused tokens", async () => {
    const fixture = await seedOrg();
    mocks.sendOrganizationInvitationEmail.mockResolvedValue(undefined);
    const inviteeEmail = `new-${randomUUID()}@example.invalid`;
    const inviteeId = randomUUID();
    await db.insert(users).values({
      id: inviteeId,
      email: inviteeEmail,
      displayName: "Invitee",
      emailVerified: true,
    });

    await inviteOrganizationMember({
      actorUserId: fixture.ownerId,
      organizationId: fixture.organizationId,
      email: inviteeEmail,
      role: "admin",
    });
    const token = tokenFromLastEmail();

    await expect(
      acceptOrganizationInvitationByToken({
        userId: fixture.outsiderId,
        userEmail: `outsider-${fixture.outsiderId}@example.invalid`,
        token,
      }),
    ).rejects.toMatchObject({ code: "invalid" });

    await acceptOrganizationInvitationByToken({
      userId: inviteeId,
      userEmail: inviteeEmail,
      token,
    });
    const [joined] = await db
      .select()
      .from(memberships)
      .where(eq(memberships.userId, inviteeId));
    expect(joined?.role).toBe("admin");

    await expect(
      acceptOrganizationInvitationByToken({
        userId: inviteeId,
        userEmail: inviteeEmail,
        token,
      }),
    ).rejects.toMatchObject({ code: "invalid" });

    const expiredEmail = `expired-${randomUUID()}@example.invalid`;
    await inviteOrganizationMember({
      actorUserId: fixture.ownerId,
      organizationId: fixture.organizationId,
      email: expiredEmail,
      role: "member",
    });
    const expiredToken = tokenFromLastEmail();
    const createdAt = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
    await db
      .update(organizationInvitations)
      .set({
        createdAt,
        expiresAt: new Date(createdAt.getTime() + 1000),
      })
      .where(eq(organizationInvitations.email, expiredEmail));
    const expiredUserId = randomUUID();
    await db.insert(users).values({
      id: expiredUserId,
      email: expiredEmail,
      displayName: "Expired",
      emailVerified: true,
    });
    await expect(
      acceptOrganizationInvitationByToken({
        userId: expiredUserId,
        userEmail: expiredEmail,
        token: expiredToken,
      }),
    ).rejects.toBeInstanceOf(OrganizationInvitationError);

    const revokedEmail = `revoked-${randomUUID()}@example.invalid`;
    await inviteOrganizationMember({
      actorUserId: fixture.ownerId,
      organizationId: fixture.organizationId,
      email: revokedEmail,
      role: "member",
    });
    const revokedToken = tokenFromLastEmail();
    const team = await listOrganizationTeam(
      fixture.ownerId,
      fixture.organizationId,
    );
    const pending = team.invitations.find((row) => row.email === revokedEmail);
    await revokeOrganizationInvitation({
      actorUserId: fixture.ownerId,
      organizationId: fixture.organizationId,
      invitationId: pending!.id,
    });
    const revokedUserId = randomUUID();
    await db.insert(users).values({
      id: revokedUserId,
      email: revokedEmail,
      displayName: "Revoked",
      emailVerified: true,
    });
    await expect(
      acceptOrganizationInvitationByToken({
        userId: revokedUserId,
        userEmail: revokedEmail,
        token: revokedToken,
      }),
    ).rejects.toMatchObject({ code: "invalid" });
  });

  it("allows a new invite after the previous invitation expired", async () => {
    const fixture = await seedOrg();
    mocks.sendOrganizationInvitationEmail.mockResolvedValue(undefined);
    const email = `reinvite-${randomUUID()}@example.invalid`;
    await inviteOrganizationMember({
      actorUserId: fixture.ownerId,
      organizationId: fixture.organizationId,
      email,
      role: "member",
    });
    const expiredToken = tokenFromLastEmail();
    const createdAt = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
    await db
      .update(organizationInvitations)
      .set({
        createdAt,
        expiresAt: new Date(createdAt.getTime() + 1000),
      })
      .where(eq(organizationInvitations.email, email));

    await inviteOrganizationMember({
      actorUserId: fixture.ownerId,
      organizationId: fixture.organizationId,
      email,
      role: "admin",
    });
    const freshToken = tokenFromLastEmail();
    expect(freshToken).not.toBe(expiredToken);

    const inviteeId = randomUUID();
    await db.insert(users).values({
      id: inviteeId,
      email,
      displayName: "Reinvite",
      emailVerified: true,
    });
    await expect(
      acceptOrganizationInvitationByToken({
        userId: inviteeId,
        userEmail: email,
        token: expiredToken,
      }),
    ).rejects.toMatchObject({ code: "invalid" });
    await acceptOrganizationInvitationByToken({
      userId: inviteeId,
      userEmail: email,
      token: freshToken,
    });
    const [joined] = await db
      .select()
      .from(memberships)
      .where(eq(memberships.userId, inviteeId));
    expect(joined?.role).toBe("admin");
  });

  it("invalidates the previous token when an invitation is resent", async () => {
    const fixture = await seedOrg();
    mocks.sendOrganizationInvitationEmail.mockResolvedValue(undefined);
    const email = `resend-${randomUUID()}@example.invalid`;
    await inviteOrganizationMember({
      actorUserId: fixture.ownerId,
      organizationId: fixture.organizationId,
      email,
      role: "member",
    });
    const oldToken = tokenFromLastEmail();
    const team = await listOrganizationTeam(
      fixture.ownerId,
      fixture.organizationId,
    );
    const pending = team.invitations.find((row) => row.email === email);
    await resendOrganizationInvitation({
      actorUserId: fixture.ownerId,
      organizationId: fixture.organizationId,
      invitationId: pending!.id,
    });
    const newToken = tokenFromLastEmail();
    expect(newToken).not.toBe(oldToken);

    const inviteeId = randomUUID();
    await db.insert(users).values({
      id: inviteeId,
      email,
      displayName: "Resend",
      emailVerified: true,
    });
    await expect(
      acceptOrganizationInvitationByToken({
        userId: inviteeId,
        userEmail: email,
        token: oldToken,
      }),
    ).rejects.toMatchObject({ code: "invalid" });
    await acceptOrganizationInvitationByToken({
      userId: inviteeId,
      userEmail: email,
      token: newToken,
    });
  });

  it("refuses accept-by-id when the signed-in email does not match", async () => {
    const fixture = await seedOrg();
    mocks.sendOrganizationInvitationEmail.mockResolvedValue(undefined);
    const email = `byid-${randomUUID()}@example.invalid`;
    await inviteOrganizationMember({
      actorUserId: fixture.ownerId,
      organizationId: fixture.organizationId,
      email,
      role: "member",
    });
    const team = await listOrganizationTeam(
      fixture.ownerId,
      fixture.organizationId,
    );
    const pending = team.invitations.find((row) => row.email === email);
    await expect(
      acceptOrganizationInvitationById({
        userId: fixture.outsiderId,
        userEmail: `outsider-${fixture.outsiderId}@example.invalid`,
        invitationId: pending!.id,
      }),
    ).rejects.toMatchObject({ code: "invalid" });
  });

  it("prevents an admin from acting on an owner", async () => {
    const fixture = await seedOrg();
    const adminId = randomUUID();
    await db.insert(users).values({
      id: adminId,
      email: `admin-${adminId}@example.invalid`,
      displayName: "Admin",
      emailVerified: true,
    });
    await db.insert(memberships).values({
      organizationId: fixture.organizationId,
      userId: adminId,
      role: "admin",
    });
    const team = await listOrganizationTeam(
      fixture.ownerId,
      fixture.organizationId,
    );
    const ownerMembership = team.members.find(
      (member) => member.userId === fixture.ownerId,
    );
    await expect(
      changeOrganizationMemberRole({
        actorUserId: adminId,
        organizationId: fixture.organizationId,
        membershipId: ownerMembership!.membershipId,
        role: "admin",
      }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      removeOrganizationMember({
        actorUserId: adminId,
        organizationId: fixture.organizationId,
        membershipId: ownerMembership!.membershipId,
      }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      inviteOrganizationMember({
        actorUserId: adminId,
        organizationId: fixture.organizationId,
        email: `owner-invite-${randomUUID()}@example.invalid`,
        role: "owner",
      }),
    ).rejects.toMatchObject({ code: "forbidden" });
  });

  it("caps an organisation at 5 seats including pending invitations", async () => {
    const fixture = await seedOrg();
    mocks.sendOrganizationInvitationEmail.mockResolvedValue(undefined);
    vi.stubEnv("WEBPROBE_ORG_SEAT_LIMIT", "");

    for (let index = 0; index < 3; index += 1) {
      await inviteOrganizationMember({
        actorUserId: fixture.ownerId,
        organizationId: fixture.organizationId,
        email: `seat-${index}-${randomUUID()}@example.invalid`,
        role: "member",
      });
    }

    const team = await listOrganizationTeam(
      fixture.ownerId,
      fixture.organizationId,
    );
    expect(team.seats).toEqual({ used: 5, limit: 5 });

    await expect(
      inviteOrganizationMember({
        actorUserId: fixture.ownerId,
        organizationId: fixture.organizationId,
        email: `seat-overflow-${randomUUID()}@example.invalid`,
        role: "member",
      }),
    ).rejects.toMatchObject({ code: "seat-limit" });

    vi.stubEnv("WEBPROBE_ORG_SEAT_LIMIT", "10");
    await inviteOrganizationMember({
      actorUserId: fixture.ownerId,
      organizationId: fixture.organizationId,
      email: `seat-override-${randomUUID()}@example.invalid`,
      role: "member",
    });
  });

  it("refuses to remove or demote the last owner and protects the owner account", async () => {
    const fixture = await seedOrg();
    const team = await listOrganizationTeam(
      fixture.ownerId,
      fixture.organizationId,
    );
    const ownerMembership = team.members.find(
      (member) => member.userId === fixture.ownerId,
    );
    await expect(
      changeOrganizationMemberRole({
        actorUserId: fixture.ownerId,
        organizationId: fixture.organizationId,
        membershipId: ownerMembership!.membershipId,
        role: "admin",
      }),
    ).rejects.toMatchObject({ code: "last-owner" });
    await expect(
      removeOrganizationMember({
        actorUserId: fixture.ownerId,
        organizationId: fixture.organizationId,
        membershipId: ownerMembership!.membershipId,
      }),
    ).rejects.toMatchObject({ code: "last-owner" });

    vi.stubEnv("WEBPROBE_OWNER_USER_ID", fixture.ownerId);
    vi.stubEnv("WEBPROBE_OWNER_ORGANIZATION_ID", fixture.organizationId);
    await expect(
      inviteOrganizationMember({
        actorUserId: fixture.ownerId,
        organizationId: fixture.organizationId,
        email: `blocked-${randomUUID()}@example.invalid`,
        role: "member",
      }),
    ).rejects.toMatchObject({ code: "owner-org-protected" });
    await expect(
      removeOrganizationMember({
        actorUserId: fixture.ownerId,
        organizationId: fixture.organizationId,
        membershipId: ownerMembership!.membershipId,
      }),
    ).rejects.toMatchObject({ code: "owner-protected" });
  });
});
