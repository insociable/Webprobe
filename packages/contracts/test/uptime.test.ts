import { describe, expect, it } from "vitest";
import {
  allowedUptimeIntervals,
  resolveUptimeMinIntervalMinutes,
} from "../src/uptime.js";

describe("uptime interval policy", () => {
  it("keeps the minimum interval configurable from one place", () => {
    expect(resolveUptimeMinIntervalMinutes({})).toBe(1);
    expect(
      allowedUptimeIntervals({ WEBPROBE_UPTIME_MIN_INTERVAL_MINUTES: "5" }),
    ).toEqual([5, 15, 60]);
  });
});
