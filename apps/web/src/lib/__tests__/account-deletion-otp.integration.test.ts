import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  authVerifications,
  memberships,
  organizations,
  users,
} from "@agency-saas/db";
import { eq } from "drizzle-orm";

const mocks = vi.hoisted(() => ({
  sendAccountDeletionOtpEmail: vi.fn(),
  sendAuthOtpEmail: vi.fn(),
}));

vi.mock("../email", () => ({
  sendAccountDeletionOtpEmail: mocks.sendAccountDeletionOtpEmail,
  sendAuthOtpEmail: mocks.sendAuthOtpEmail,
}));

import { auth } from "../auth";
import {
  consumeAccountDeletionOtp,
  sendAccountDeletionOtp,
} from "../account-deletion-otp";
import { deleteAccountForUser } from "../account-rights";
import { db } from "../database";
import { hashAuthVerificationIdentifier } from "../auth-verification-ids";

const describeIntegration =
  process.env.RUN_DB_INTEGRATION === "1" &&
  process.env.RUN_REDIS_INTEGRATION === "1"
    ? describe
    : describe.skip;

afterEach(() => {
  mocks.sendAccountDeletionOtpEmail.mockReset();
  mocks.sendAuthOtpEmail.mockReset();
});

describeIntegration("account deletion OTP", () => {
  it("consumes a deletion code once and rejects reuse, login codes and a fourth send", async () => {
    const userId = randomUUID();
    const organizationId = randomUUID();
    const email = `delete-otp-${userId}@example.invalid`;
    await db.insert(users).values({
      id: userId,
      email,
      displayName: "Owner",
      emailVerified: true,
    });
    await db.insert(organizations).values({ id: organizationId, name: "OTP" });
    await db
      .insert(memberships)
      .values({ organizationId, userId, role: "owner" });

    mocks.sendAccountDeletionOtpEmail.mockResolvedValue(undefined);
    mocks.sendAuthOtpEmail.mockResolvedValue(undefined);

    await sendAccountDeletionOtp({ userId, email });
    const firstOtp = mocks.sendAccountDeletionOtpEmail.mock.calls[0]?.[0]
      ?.otp as string;
    expect(firstOtp).toMatch(/^\d{6}$/);

    await consumeAccountDeletionOtp({ userId, otp: firstOtp });
    await expect(
      consumeAccountDeletionOtp({ userId, otp: firstOtp }),
    ).rejects.toMatchObject({ code: "invalid" });

    await sendAccountDeletionOtp({ userId, email });
    const validOtp = mocks.sendAccountDeletionOtpEmail.mock.calls.at(-1)?.[0]
      ?.otp as string;
    await consumeAccountDeletionOtp({ userId, otp: validOtp });
    await deleteAccountForUser(userId, email);
    const remaining = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, userId));
    expect(remaining).toHaveLength(0);

    const baseUrl = process.env.BETTER_AUTH_URL?.trim();
    if (!baseUrl) throw new Error("BETTER_AUTH_URL is required");
    await db.insert(users).values({
      id: userId,
      email,
      displayName: "Owner",
      emailVerified: true,
    });
    const sendLogin = await auth.handler(
      new Request(`${baseUrl}/api/auth/email-otp/send-verification-otp`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: new URL(baseUrl).origin,
        },
        body: JSON.stringify({ email, type: "sign-in" }),
      }),
    );
    expect(sendLogin.status).toBe(200);
    const loginOtp = mocks.sendAuthOtpEmail.mock.calls[0]?.[0]?.otp as string;
    expect(loginOtp).toMatch(/^\d{6}$/);
    await expect(
      consumeAccountDeletionOtp({ userId, otp: loginOtp }),
    ).rejects.toMatchObject({ code: "invalid" });

    const signIn = await auth.handler(
      new Request(`${baseUrl}/api/auth/sign-in/email-otp`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: new URL(baseUrl).origin,
        },
        body: JSON.stringify({ email, otp: loginOtp }),
      }),
    );
    expect(signIn.status).toBe(200);

    await sendAccountDeletionOtp({ userId, email });
    await expect(
      sendAccountDeletionOtp({ userId, email }),
    ).rejects.toMatchObject({ code: "rate-limited" });

    await db.delete(users).where(eq(users.id, userId));
    await db
      .delete(authVerifications)
      .where(
        eq(
          authVerifications.identifier,
          hashAuthVerificationIdentifier(`sign-in-otp-${email}`),
        ),
      );
  });
});
