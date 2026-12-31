import { z } from "zod";

export const UPTIME_QUEUE_NAME = "site-uptime";

export const UPTIME_INTERVAL_CHOICES = [1, 5, 15, 60] as const;
export type UptimeIntervalMinutes = (typeof UPTIME_INTERVAL_CHOICES)[number];

export const UPTIME_DEFAULT_INTERVAL_MINUTES: UptimeIntervalMinutes = 5;
export const UPTIME_DEFAULT_FAILURE_THRESHOLD = 2;
export const UPTIME_MAX_EXTRA_URLS = 3;
export const UPTIME_RAW_RETENTION_DAYS = 30;
export const UPTIME_DAILY_RETENTION_DAYS = 400;
export const UPTIME_TLS_ALERT_DAYS = 14;
export const UPTIME_CHECK_TIMEOUT_MS = 10_000;
export const UPTIME_MAX_BODY_BYTES = 16_384;
export const UPTIME_ALERT_COOLDOWN_MS = 15 * 60_000;
export const UPTIME_MAX_WEBHOOK_ATTEMPTS = 6;
export const UPTIME_CLOSED_INCIDENT_RETENTION_DAYS = 396;
export const UPTIME_ALERT_DELIVERY_RETENTION_DAYS = 30;
export const UPTIME_RETENTION_BATCH_SIZE = 5000;

export const UptimeIntervalMinutesSchema = z.union([
  z.literal(1),
  z.literal(5),
  z.literal(15),
  z.literal(60),
]);

export function resolveUptimeMinIntervalMinutes(
  env: Record<string, string | undefined> = {},
): number {
  const raw = env.WEBPROBE_UPTIME_MIN_INTERVAL_MINUTES?.trim();
  if (!raw) return 1;
  if (!/^\d+$/.test(raw)) {
    throw new Error("WEBPROBE_UPTIME_MIN_INTERVAL_MINUTES must be an integer");
  }
  const value = Number(raw);
  if (!UPTIME_INTERVAL_CHOICES.includes(value as UptimeIntervalMinutes)) {
    throw new Error(
      "WEBPROBE_UPTIME_MIN_INTERVAL_MINUTES must be 1, 5, 15 or 60",
    );
  }
  return value;
}

export function allowedUptimeIntervals(
  env: Record<string, string | undefined> = {},
): UptimeIntervalMinutes[] {
  const minimum = resolveUptimeMinIntervalMinutes(env);
  return UPTIME_INTERVAL_CHOICES.filter((value) => value >= minimum);
}

export function isAllowedUptimeInterval(
  value: number,
  env: Record<string, string | undefined> = {},
): value is UptimeIntervalMinutes {
  return allowedUptimeIntervals(env).includes(value as UptimeIntervalMinutes);
}

export const UptimeMonitorUpdateSchema = z.object({
  enabled: z.boolean(),
  intervalMinutes: UptimeIntervalMinutesSchema,
  extraUrls: z.array(z.string().url().max(2048)).max(UPTIME_MAX_EXTRA_URLS),
  mutedUntil: z.string().datetime().nullable().optional(),
  maintenanceUntil: z.string().datetime().nullable().optional(),
});
export type UptimeMonitorUpdate = z.infer<typeof UptimeMonitorUpdateSchema>;

export const NotificationChannelKindSchema = z.enum([
  "email",
  "webhook",
  "slack",
  "discord",
]);
export type NotificationChannelKind = z.infer<
  typeof NotificationChannelKindSchema
>;

export const NotificationChannelCreateSchema = z.object({
  kind: NotificationChannelKindSchema,
  name: z.string().trim().min(2).max(80),
  destinationUrl: z.string().url().max(2048).optional(),
  emailMemberUserIds: z.array(z.string().uuid()).max(5).optional(),
  alertIncidentOpen: z.boolean().default(true),
  alertIncidentClose: z.boolean().default(true),
  alertTlsExpiry: z.boolean().default(true),
  alertScanScoreDrop: z.boolean().default(false),
});
export type NotificationChannelCreate = z.infer<
  typeof NotificationChannelCreateSchema
>;

export const UptimeJobSchema = z.object({
  monitorId: z.string().uuid(),
  organizationId: z.string().uuid(),
  siteId: z.string().uuid(),
  scheduledFor: z.string().datetime(),
});
export type UptimeJob = z.infer<typeof UptimeJobSchema>;
