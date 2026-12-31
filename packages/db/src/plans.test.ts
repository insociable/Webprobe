import { describe, it, expect, vi } from "vitest";
import {
  historyStart,
  monthKey,
  planFor,
  reserveDeep,
  reserveSites,
  siteIncluded,
} from "./plans.js";

describe("Hosted history and UTC billing windows", () => {
  it("keeps the existing self-hosted history", () => {
    expect(historyStart("community")).toBeNull();
    expect(historyStart("owner")).toBeNull();
  });
  it("uses 30 days or six calendar months, including month-end clamping", () => {
    const now = new Date("2028-08-31T12:15:00Z");
    expect(historyStart("free", now)?.toISOString()).toBe(
      "2028-08-01T12:15:00.000Z",
    );
    expect(historyStart("pro", now)?.toISOString()).toBe(
      "2028-02-29T12:15:00.000Z",
    );
    expect(monthKey(new Date("2027-01-01T00:30:00+01:00"))).toBe("2026-12");
  });
});

describe("Private owner grant", () => {
  it("only exempts the configured verified sole owner, preserving commercial limits", async () => {
    vi.stubEnv("WEBPROBE_HOSTED_PLANS", "1");
    vi.stubEnv("WEBPROBE_OWNER_ORGANIZATION_ID", "private-org");
    vi.stubEnv("WEBPROBE_OWNER_USER_ID", "private-user");
    const owner = { userId: "private-user", role: "owner", verified: true };
    const reader = (members: object[], billing: object[] = []) => {
      let calls = 0;
      return {
        select: () => {
          const result = calls++ === 0 ? members : billing;
          return {
            from: () => ({
              innerJoin: () => ({
                where: () => ({ limit: async () => result }),
              }),
              where: () => ({ limit: async () => result }),
            }),
          };
        },
      } as unknown as Parameters<typeof planFor>[0];
    };
    try {
      expect(await planFor(reader([owner]), "private-org")).toBe("owner");
      expect(await planFor(reader([owner]), "other-org")).toBe("free");
      expect(
        await planFor(reader([{ ...owner, verified: false }]), "private-org"),
      ).toBe("free");
      expect(
        await planFor(reader([{ ...owner, role: "admin" }]), "private-org"),
      ).toBe("free");
      expect(
        await planFor(
          reader([owner, { ...owner, userId: "other" }]),
          "private-org",
        ),
      ).toBe("free");
      expect(
        await planFor(reader([{ until: new Date("2099-01-01") }]), "other-org"),
      ).toBe("pro");
      const tx = {
        ...reader([owner]),
        execute: async () => undefined,
      } as unknown as Parameters<typeof reserveSites>[0];
      await expect(
        reserveSites(tx, "private-org", 100),
      ).resolves.toBeUndefined();
      await expect(
        reserveDeep(tx, "private-org", "owner", new Date()),
      ).resolves.toBeUndefined();
      await expect(
        siteIncluded(reader([]), "private-org", "any-site", "owner"),
      ).resolves.toBe(true);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("fails closed when the owner environment is incomplete", async () => {
    vi.stubEnv("WEBPROBE_HOSTED_PLANS", "1");
    vi.stubEnv("WEBPROBE_OWNER_ORGANIZATION_ID", "private-org");
    vi.stubEnv("WEBPROBE_OWNER_USER_ID", "");
    const reader = {
      select: () => ({
        from: () => ({
          innerJoin: () => ({
            where: () => ({
              limit: async () => [
                { userId: "private-user", role: "owner", verified: true },
              ],
            }),
          }),
          where: () => ({ limit: async () => [] }),
        }),
      }),
    } as unknown as Parameters<typeof planFor>[0];
    try {
      expect(await planFor(reader, "private-org")).toBe("free");
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
