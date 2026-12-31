import { describe, expect, it } from "vitest";
import {
  ScanScheduleInputSchema,
  WeeklyScanScheduleInputSchema,
} from "../src/scan-schedule.js";

describe("ScanScheduleInputSchema", () => {
  it("accepts a valid weekly schedule", () => {
    expect(
      WeeklyScanScheduleInputSchema.parse({
        dayOfWeek: 1,
        minuteOfDay: 9 * 60,
        timeZone: "Europe/Paris",
      }),
    ).toEqual({
      enabled: true,
      frequency: "weekly",
      dayOfWeek: 1,
      minuteOfDay: 540,
      timeZone: "Europe/Paris",
    });
  });

  it("accepts daily and monthly schedules", () => {
    expect(
      ScanScheduleInputSchema.parse({
        frequency: "daily",
        minuteOfDay: 8 * 60,
        timeZone: "Europe/Paris",
      }),
    ).toMatchObject({ frequency: "daily", minuteOfDay: 480 });

    expect(
      ScanScheduleInputSchema.parse({
        frequency: "monthly",
        dayOfMonth: 15,
        minuteOfDay: 9 * 60,
        timeZone: "Europe/Paris",
      }),
    ).toMatchObject({ frequency: "monthly", dayOfMonth: 15 });
  });

  it.each([
    { dayOfWeek: 0, minuteOfDay: 540, timeZone: "Europe/Paris" },
    { dayOfWeek: 8, minuteOfDay: 540, timeZone: "Europe/Paris" },
    { dayOfWeek: 1, minuteOfDay: -1, timeZone: "Europe/Paris" },
    { dayOfWeek: 1, minuteOfDay: 1440, timeZone: "Europe/Paris" },
    { dayOfWeek: 1, minuteOfDay: 540, timeZone: "Mars/Olympus" },
    {
      frequency: "monthly",
      minuteOfDay: 540,
      timeZone: "Europe/Paris",
    },
    {
      frequency: "yearly",
      dayOfWeek: 1,
      minuteOfDay: 540,
      timeZone: "Europe/Paris",
    },
  ])("rejects invalid schedule %#", (input) => {
    expect(() => ScanScheduleInputSchema.parse(input)).toThrow();
  });
});
