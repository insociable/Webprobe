import { describe, expect, it } from "vitest";
import { clampUptimeIntervalMinutes, uptimePlanLimits } from "./plans.js";

describe("uptime plan limits", () => {
  it("maps free, pro and community/owner without touching prices", () => {
    expect(uptimePlanLimits("free")).toEqual({
      minIntervalMinutes: 15,
      maxExtraUrls: 0,
    });
    expect(uptimePlanLimits("pro")).toEqual({
      minIntervalMinutes: 5,
      maxExtraUrls: 3,
    });
    expect(uptimePlanLimits("community").minIntervalMinutes).toBe(1);
    expect(uptimePlanLimits("owner").maxExtraUrls).toBe(3);
  });

  it("keeps the technical floor above the plan minimum", () => {
    expect(clampUptimeIntervalMinutes(1, "community", 5)).toBe(5);
    expect(clampUptimeIntervalMinutes(1, "free", 1)).toBe(15);
    expect(clampUptimeIntervalMinutes(5, "pro", 1)).toBe(5);
  });
});
