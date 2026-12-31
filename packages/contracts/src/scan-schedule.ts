import { z } from "zod";

export const WeeklyScanDaySchema = z.number().int().min(1).max(7);
export const MonthlyScanDaySchema = z.number().int().min(1).max(31);
export const WeeklyScanMinuteOfDaySchema = z.number().int().min(0).max(1439);
export const ScanFrequencySchema = z.enum(["daily", "weekly", "monthly"]);

export const TimeZoneSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .refine((value) => {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: value }).format();
      return true;
    } catch {
      return false;
    }
  }, "Invalid IANA time zone");

export const ScanScheduleInputSchema = z
  .object({
    enabled: z.boolean().default(true),
    frequency: ScanFrequencySchema.default("weekly"),
    dayOfWeek: WeeklyScanDaySchema.default(1),
    dayOfMonth: MonthlyScanDaySchema.optional(),
    minuteOfDay: WeeklyScanMinuteOfDaySchema,
    timeZone: TimeZoneSchema.default("Europe/Paris"),
  })
  .superRefine((value, ctx) => {
    if (value.frequency === "monthly" && value.dayOfMonth === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["dayOfMonth"],
        message: "Monthly schedules require a day of month",
      });
    }
  });

export const WeeklyScanScheduleInputSchema = ScanScheduleInputSchema;

export type ScanFrequency = z.infer<typeof ScanFrequencySchema>;
export type ScanScheduleInput = z.input<typeof ScanScheduleInputSchema>;
export type ScanSchedule = z.output<typeof ScanScheduleInputSchema>;
export type WeeklyScanScheduleInput = ScanScheduleInput;
export type WeeklyScanSchedule = ScanSchedule;
