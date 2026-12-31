export type UptimeMonitorState = {
  consecutiveFailures: number;
  awaitingRecheck: boolean;
  incidentOpen: boolean;
  failureThreshold: number;
};

export type UptimeIncidentDecision = {
  consecutiveFailures: number;
  awaitingRecheck: boolean;
  incidentOpen: boolean;
  shouldRecheck: boolean;
  openedIncident: boolean;
  closedIncident: boolean;
  currentStatus: "up" | "down";
};

export function applyUptimeCheckResult(
  state: UptimeMonitorState,
  ok: boolean,
  options: { isRecheck?: boolean } = {},
): UptimeIncidentDecision {
  const threshold = Math.max(1, state.failureThreshold);

  if (ok) {
    return {
      consecutiveFailures: 0,
      awaitingRecheck: false,
      incidentOpen: false,
      shouldRecheck: false,
      openedIncident: false,
      closedIncident: state.incidentOpen,
      currentStatus: "up",
    };
  }

  if (options.isRecheck || state.awaitingRecheck) {
    return {
      consecutiveFailures: Math.max(state.consecutiveFailures, threshold),
      awaitingRecheck: false,
      incidentOpen: true,
      shouldRecheck: false,
      openedIncident: !state.incidentOpen,
      closedIncident: false,
      currentStatus: "down",
    };
  }

  const consecutiveFailures = state.consecutiveFailures + 1;
  if (consecutiveFailures >= threshold && !state.incidentOpen) {
    return {
      consecutiveFailures,
      awaitingRecheck: true,
      incidentOpen: false,
      shouldRecheck: true,
      openedIncident: false,
      closedIncident: false,
      currentStatus: "up",
    };
  }

  return {
    consecutiveFailures,
    awaitingRecheck: false,
    incidentOpen: state.incidentOpen,
    shouldRecheck: false,
    openedIncident: false,
    closedIncident: false,
    currentStatus: state.incidentOpen ? "down" : "up",
  };
}

export function computeUptimePercent(
  success: number,
  total: number,
): number | null {
  if (total <= 0) return null;
  return Math.round((success / total) * 10_000) / 100;
}

export function nextUptimeCheckAt(
  scheduledFor: Date,
  intervalMinutes: number,
  random: () => number = Math.random,
  now = scheduledFor,
): Date {
  const intervalMs = Math.max(1, intervalMinutes) * 60_000;
  const jitterCap = Math.min(30_000, Math.floor(intervalMs * 0.2));
  const unit = Math.max(0, Math.min(1, random()));
  const jitterMs = Math.floor((unit * 2 - 1) * jitterCap);
  let next = scheduledFor.getTime() + intervalMs;
  while (next <= now.getTime()) {
    next += intervalMs;
  }
  const jittered = next + jitterMs;
  return new Date(jittered > now.getTime() ? jittered : next);
}

export function nominalNextUptimeCheckAt(
  scheduledFor: Date,
  intervalMinutes: number,
  now = scheduledFor,
): Date {
  const intervalMs = Math.max(1, intervalMinutes) * 60_000;
  let next = scheduledFor.getTime() + intervalMs;
  while (next <= now.getTime()) {
    next += intervalMs;
  }
  return new Date(next);
}

export function staggeredFirstCheckAt(
  siteId: string,
  now: Date,
  intervalMinutes: number,
): Date {
  let hash = 0;
  for (const char of siteId) {
    hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  }
  const windowMs = Math.max(1, intervalMinutes) * 60_000;
  return new Date(now.getTime() + (hash % windowMs));
}

export function utcDay(value: Date): string {
  return value.toISOString().slice(0, 10);
}

export function isAlertSuppressed(
  now: Date,
  mutedUntil: Date | null,
  maintenanceUntil: Date | null,
): boolean {
  return Boolean(
    (mutedUntil && mutedUntil.getTime() > now.getTime()) ||
      (maintenanceUntil && maintenanceUntil.getTime() > now.getTime()),
  );
}

export function shouldSendTlsExpiryAlert(
  daysRemaining: number | null,
  lastAlertOn: string | null,
  today: string,
  thresholdDays = 14,
): boolean {
  if (daysRemaining === null || daysRemaining >= thresholdDays) return false;
  return lastAlertOn !== today;
}
