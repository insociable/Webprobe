import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import { authVerifications } from "@agency-saas/db";
import { eq } from "drizzle-orm";
import { db } from "./database";
import { sendAccountDeletionOtpEmail } from "./email";
import {
  accountDeletionOtpIdentifier,
  hashAuthVerificationIdentifier,
} from "./auth-verification-ids";
import { incrementWindowCounter } from "./valkey";

const OTP_TTL_MS = 5 * 60 * 1000;
const SEND_WINDOW_SECONDS = 15 * 60;
const SEND_MAX = 3;
const VERIFY_WINDOW_SECONDS = 15 * 60;
const VERIFY_MAX = 6;
const OTP_ATTEMPTS_MAX = 3;

export class AccountDeletionOtpError extends Error {
  constructor(
    message: string,
    readonly code: "rate-limited" | "unavailable" | "invalid",
  ) {
    super(message);
    this.name = "AccountDeletionOtpError";
  }
}

function hashOtp(otp: string): string {
  return createHash("sha256").update(otp, "utf8").digest("base64url");
}

function storedIdentifier(userId: string): string {
  return hashAuthVerificationIdentifier(accountDeletionOtpIdentifier(userId));
}

function splitStoredValue(value: string): { hash: string; attempts: number } {
  const separator = value.lastIndexOf(":");
  if (separator === -1) return { hash: value, attempts: 0 };
  const attempts = Number(value.slice(separator + 1));
  return {
    hash: value.slice(0, separator),
    attempts: Number.isInteger(attempts) && attempts >= 0 ? attempts : 0,
  };
}

function hashesEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  if (leftBuffer.length !== rightBuffer.length) return false;
  return timingSafeEqual(leftBuffer, rightBuffer);
}

async function deleteStoredOtp(userId: string): Promise<void> {
  await db
    .delete(authVerifications)
    .where(eq(authVerifications.identifier, storedIdentifier(userId)));
}

export async function sendAccountDeletionOtp(input: {
  userId: string;
  email: string;
}): Promise<void> {
  const sendCount = await incrementWindowCounter(
    `account-deletion:send:${input.userId}`,
    SEND_WINDOW_SECONDS,
  );
  if (sendCount === null) {
    throw new AccountDeletionOtpError(
      "Deletion OTP rate limiter unavailable",
      "unavailable",
    );
  }
  if (sendCount > SEND_MAX) {
    throw new AccountDeletionOtpError(
      "Deletion OTP send rate limited",
      "rate-limited",
    );
  }

  const otp = randomInt(0, 1_000_000).toString().padStart(6, "0");
  const identifier = storedIdentifier(input.userId);
  const expiresAt = new Date(Date.now() + OTP_TTL_MS);

  await db.transaction(async (tx) => {
    await tx
      .delete(authVerifications)
      .where(eq(authVerifications.identifier, identifier));
    await tx.insert(authVerifications).values({
      identifier,
      value: `${hashOtp(otp)}:0`,
      expiresAt,
    });
  });

  try {
    await sendAccountDeletionOtpEmail({ email: input.email, otp });
  } catch (error) {
    await deleteStoredOtp(input.userId);
    throw error;
  }
}

export async function consumeAccountDeletionOtp(input: {
  userId: string;
  otp: string;
}): Promise<void> {
  const verifyCount = await incrementWindowCounter(
    `account-deletion:verify:${input.userId}`,
    VERIFY_WINDOW_SECONDS,
  );
  if (verifyCount === null) {
    throw new AccountDeletionOtpError(
      "Deletion OTP rate limiter unavailable",
      "unavailable",
    );
  }
  if (verifyCount > VERIFY_MAX) {
    await deleteStoredOtp(input.userId);
    throw new AccountDeletionOtpError(
      "Deletion OTP verification rate limited",
      "rate-limited",
    );
  }

  const identifier = storedIdentifier(input.userId);
  const consumed = await db.transaction(async (tx) => {
    const [row] = await tx
      .select({
        id: authVerifications.id,
        value: authVerifications.value,
        expiresAt: authVerifications.expiresAt,
      })
      .from(authVerifications)
      .where(eq(authVerifications.identifier, identifier))
      .for("update")
      .limit(1);

    if (!row || row.expiresAt.getTime() <= Date.now()) {
      if (row) {
        await tx
          .delete(authVerifications)
          .where(eq(authVerifications.id, row.id));
      }
      return false;
    }

    const stored = splitStoredValue(row.value);
    if (stored.attempts >= OTP_ATTEMPTS_MAX) {
      await tx
        .delete(authVerifications)
        .where(eq(authVerifications.id, row.id));
      return false;
    }

    if (!hashesEqual(stored.hash, hashOtp(input.otp))) {
      const attempts = stored.attempts + 1;
      if (attempts >= OTP_ATTEMPTS_MAX) {
        await tx
          .delete(authVerifications)
          .where(eq(authVerifications.id, row.id));
      } else {
        await tx
          .update(authVerifications)
          .set({
            value: `${stored.hash}:${attempts}`,
            updatedAt: new Date(),
          })
          .where(eq(authVerifications.id, row.id));
      }
      return false;
    }

    await tx.delete(authVerifications).where(eq(authVerifications.id, row.id));
    return true;
  });

  if (!consumed) {
    throw new AccountDeletionOtpError("Invalid deletion OTP", "invalid");
  }
}

export async function invalidateAccountDeletionOtp(
  userId: string,
): Promise<void> {
  await deleteStoredOtp(userId);
}
