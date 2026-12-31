import { describe, expect, it } from "vitest";
import {
  applyUptimeCheckResult,
  isAlertSuppressed,
  nextUptimeCheckAt,
  shouldSendTlsExpiryAlert,
} from "../src/uptime-incident.js";

describe("uptime incident state machine", () => {
  it("opens an incident only after N failures and a failed recheck", () => {
    const first = applyUptimeCheckResult(
      {
        consecutiveFailures: 0,
        awaitingRecheck: false,
        incidentOpen: false,
        failureThreshold: 2,
      },
      false,
    );
    expect(first.shouldRecheck).toBe(false);
    expect(first.openedIncident).toBe(false);
    expect(first.consecutiveFailures).toBe(1);

    const second = applyUptimeCheckResult(
      {
        consecutiveFailures: first.consecutiveFailures,
        awaitingRecheck: first.awaitingRecheck,
        incidentOpen: first.incidentOpen,
        failureThreshold: 2,
      },
      false,
    );
    expect(second.shouldRecheck).toBe(true);
    expect(second.openedIncident).toBe(false);

    const confirmed = applyUptimeCheckResult(
      {
        consecutiveFailures: second.consecutiveFailures,
        awaitingRecheck: true,
        incidentOpen: false,
        failureThreshold: 2,
      },
      false,
      { isRecheck: true },
    );
    expect(confirmed.openedIncident).toBe(true);
    expect(confirmed.currentStatus).toBe("down");
  });

  it("does not open an incident when the recheck succeeds", () => {
    const recovered = applyUptimeCheckResult(
      {
        consecutiveFailures: 2,
        awaitingRecheck: true,
        incidentOpen: false,
        failureThreshold: 2,
      },
      true,
      { isRecheck: true },
    );
    expect(recovered.openedIncident).toBe(false);
    expect(recovered.currentStatus).toBe("up");
    expect(recovered.consecutiveFailures).toBe(0);
  });

  it("closes an open incident on the first success", () => {
    const closed = applyUptimeCheckResult(
      {
        consecutiveFailures: 4,
        awaitingRecheck: false,
        incidentOpen: true,
        failureThreshold: 2,
      },
      true,
    );
    expect(closed.closedIncident).toBe(true);
    expect(closed.incidentOpen).toBe(false);
    expect(closed.currentStatus).toBe("up");
  });
});

describe("uptime scheduling helpers", () => {
  it("adds bounded jitter after the configured interval", () => {
    const now = new Date("2026-12-31T12:00:00.000Z");
    const next = nextUptimeCheckAt(now, 5, () => 1);
    expect(next.getTime()).toBeGreaterThan(now.getTime() + 5 * 60_000 - 1);
    expect(next.getTime()).toBeLessThanOrEqual(
      now.getTime() + 5 * 60_000 + 30_000,
    );
  });

  it("does not accumulate jitter across cycles", async () => {
    const { nominalNextUptimeCheckAt } = await import(
      "../src/uptime-incident.js"
    );
    let scheduled = new Date("2026-12-31T12:00:00.000Z");
    for (let cycle = 0; cycle < 10; cycle += 1) {
      scheduled = nominalNextUptimeCheckAt(scheduled, 1, scheduled);
    }
    expect(scheduled.toISOString()).toBe("2026-12-31T12:10:00.000Z");
  });

  it("suppresses alerts during mute or maintenance windows", () => {
    const now = new Date("2026-12-31T12:00:00.000Z");
    expect(
      isAlertSuppressed(now, new Date("2026-12-31T13:00:00.000Z"), null),
    ).toBe(true);
    expect(isAlertSuppressed(now, null, null)).toBe(false);
  });

  it("sends a TLS expiry alert at most once per day", () => {
    expect(shouldSendTlsExpiryAlert(10, null, "2026-12-31")).toBe(true);
    expect(shouldSendTlsExpiryAlert(10, "2026-12-31", "2026-12-31")).toBe(
      false,
    );
    expect(shouldSendTlsExpiryAlert(20, null, "2026-12-31")).toBe(false);
  });
});
