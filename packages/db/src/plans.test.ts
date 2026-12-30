import { describe, it, expect } from "vitest";
import { historyStart, monthKey } from "./plans.js";

describe("Hosted history and UTC billing windows", () => {
  it("keeps the existing self-hosted history", () => {
    expect(historyStart("community")).toBeNull();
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
