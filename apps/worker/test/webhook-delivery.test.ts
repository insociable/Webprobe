import { describe, expect, it } from "vitest";
import {
  isOfficialDiscordWebhookUrl,
  isOfficialSlackWebhookUrl,
} from "@agency-saas/security";
import {
  assertSafeWebhookDestination,
  postWebhookJson,
  signWebhookBody,
  verifyWebhookSignature,
} from "../src/webhook-delivery.js";

const publicResolver = async () => [{ address: "1.1.1.1", family: 4 as const }];

describe("webhook HMAC signatures", () => {
  it("signs and verifies the timestamped body", () => {
    const body = JSON.stringify({ event: "incident-open" });
    const timestamp = "1798723000";
    const signature = signWebhookBody("channel-secret", timestamp, body);
    expect(
      verifyWebhookSignature(
        "channel-secret",
        timestamp,
        body,
        `sha256=${signature}`,
      ),
    ).toBe(true);
    expect(
      verifyWebhookSignature("other-secret", timestamp, body, signature),
    ).toBe(false);
  });
});

describe("webhook destination SSRF and host allowlists", () => {
  it("accepts only official Slack and Discord webhook hosts", () => {
    expect(
      isOfficialSlackWebhookUrl(
        "https://hooks.slack.com/services/T000/B000/xxx",
      ),
    ).toBe(true);
    expect(
      isOfficialSlackWebhookUrl("https://evil.example/services/T000/B000/xxx"),
    ).toBe(false);
    expect(
      isOfficialDiscordWebhookUrl("https://discord.com/api/webhooks/123/abc"),
    ).toBe(true);
    expect(
      isOfficialDiscordWebhookUrl("https://discord.example/api/webhooks/1/a"),
    ).toBe(false);
  });

  it("rejects webhook destinations that resolve to private IPs", async () => {
    await expect(
      assertSafeWebhookDestination(
        "https://hooks.example.com/webprobe",
        "webhook",
        async () => [{ address: "10.0.0.8", family: 4 }],
      ),
    ).rejects.toMatchObject({ code: "non-public-ip" });
  });
});

describe("webhook redirects", () => {
  it.each([
    ["webhook", "https://hooks.example.com/webprobe"],
    ["slack", "https://hooks.slack.com/services/T000/B000/xxx"],
    ["discord", "https://discord.com/api/webhooks/123/abc"],
  ] as const)(
    "does not follow a 302 from a %s destination",
    async (kind, url) => {
      let calls = 0;
      await expect(
        postWebhookJson({
          url,
          kind,
          body: "{}",
          resolver: publicResolver,
          poster: async () => {
            calls += 1;
            return { statusCode: 302, location: "https://evil.example/next" };
          },
        }),
      ).rejects.toMatchObject({ code: "redirect-not-allowed" });
      expect(calls).toBe(1);
    },
  );
});
