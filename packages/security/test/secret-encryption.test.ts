import { describe, expect, it } from "vitest";
import {
  decryptSecret,
  encryptSecret,
  getSecretEncryptionKey,
  isOfficialDiscordWebhookUrl,
  isOfficialSlackWebhookUrl,
  maskSecretHint,
} from "../src/index.js";

const secret = "test-secret-encryption-key-32chars!!";

describe("secret encryption", () => {
  it("round-trips webhook URLs without storing plaintext", () => {
    const url = "https://hooks.slack.com/services/T000/B000/secret-token";
    const encrypted = encryptSecret(url, secret);
    expect(encrypted).not.toContain("secret-token");
    expect(decryptSecret(encrypted, secret)).toBe(url);
    expect(maskSecretHint(url)).toBe("hooks.slack.com …oken");
  });

  it("requires a distinct production key", () => {
    expect(() =>
      getSecretEncryptionKey({
        NODE_ENV: "production",
        BETTER_AUTH_SECRET: "a".repeat(32),
      }),
    ).toThrow();
  });
});

describe("official webhook hosts", () => {
  it("rejects lookalike Slack and Discord hosts", () => {
    expect(
      isOfficialSlackWebhookUrl("https://hooks.slack.com.evil.test/services/x"),
    ).toBe(false);
    expect(
      isOfficialDiscordWebhookUrl(
        "https://discord.com.evil.test/api/webhooks/1/a",
      ),
    ).toBe(false);
  });
});
