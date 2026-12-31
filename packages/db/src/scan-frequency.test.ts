import { describe, expect, it } from "vitest";
import {
  allowedScanFrequencies,
  clampScanFrequency,
  dailyScanAllowed,
} from "./plans.js";

describe("scan frequency plan limits", () => {
  it("allows daily scans except on the free hosted plan", () => {
    expect(dailyScanAllowed("free")).toBe(false);
    expect(dailyScanAllowed("pro")).toBe(true);
    expect(dailyScanAllowed("owner")).toBe(true);
    expect(dailyScanAllowed("community")).toBe(true);
    expect(allowedScanFrequencies("free")).toEqual(["weekly", "monthly"]);
    expect(allowedScanFrequencies("pro")).toEqual([
      "daily",
      "weekly",
      "monthly",
    ]);
  });

  it("clamps a daily schedule to weekly after a free downgrade", () => {
    expect(clampScanFrequency("daily", "free")).toBe("weekly");
    expect(clampScanFrequency("daily", "pro")).toBe("daily");
    expect(clampScanFrequency("monthly", "free")).toBe("monthly");
    expect(clampScanFrequency("unknown", "pro")).toBe("weekly");
  });
});
