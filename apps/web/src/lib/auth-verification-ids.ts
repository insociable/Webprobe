import { createHash } from "node:crypto";

export function hashAuthVerificationIdentifier(identifier: string): string {
  return createHash("sha256").update(identifier, "utf8").digest("base64url");
}

export function accountDeletionOtpIdentifier(userId: string): string {
  return `account-deletion-otp-${userId}`;
}

export function authVerificationIdentifiersForEmail(
  email: string,
  userId: string,
): string[] {
  const normalized = email.trim().toLowerCase();
  const plain = [
    `sign-in-otp-${normalized}`,
    `email-verification-otp-${normalized}`,
    `forget-password-otp-${normalized}`,
    `change-email-otp-${normalized}`,
    accountDeletionOtpIdentifier(userId),
  ];
  return [...plain, ...plain.map(hashAuthVerificationIdentifier)];
}
