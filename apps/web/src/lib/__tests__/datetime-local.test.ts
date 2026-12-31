import { describe, expect, it } from "vitest";
import {
  formatUtcToDatetimeLocal,
  parseDatetimeLocalToUtc,
  timezoneOffsetForDatetimeLocal,
} from "../datetime-local";

describe("datetime-local timezone conversion", () => {
  it("converts a browser local value to UTC without using the process TZ", () => {
    expect(parseDatetimeLocalToUtc("2026-12-31T14:30", -60)).toBe(
      "2026-12-31T13:30:00.000Z",
    );
    expect(parseDatetimeLocalToUtc("2026-12-31T14:30", 300)).toBe(
      "2026-12-31T19:30:00.000Z",
    );
    expect(formatUtcToDatetimeLocal("2026-12-31T13:30:00.000Z", -60)).toBe(
      "2026-12-31T14:30",
    );
    expect(typeof timezoneOffsetForDatetimeLocal("2026-07-01T12:00")).toBe(
      "number",
    );
  });
});
