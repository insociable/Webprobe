import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_ORGANIZATION_SEAT_LIMIT,
  getOrganizationSeatLimit,
} from "../organization-seats";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("organization seat limit", () => {
  it("defaults to 5 seats when the override is empty", async () => {
    vi.stubEnv("WEBPROBE_ORG_SEAT_LIMIT", "");
    await expect(getOrganizationSeatLimit("org")).resolves.toBe(
      DEFAULT_ORGANIZATION_SEAT_LIMIT,
    );
    expect(DEFAULT_ORGANIZATION_SEAT_LIMIT).toBe(5);
  });

  it("uses WEBPROBE_ORG_SEAT_LIMIT as an override", async () => {
    vi.stubEnv("WEBPROBE_ORG_SEAT_LIMIT", "10");
    await expect(getOrganizationSeatLimit("org")).resolves.toBe(10);
  });
});
