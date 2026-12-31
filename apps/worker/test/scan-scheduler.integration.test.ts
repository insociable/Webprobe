import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it, vi } from "vitest";
import {
  organizations,
  scanAttempts,
  scanDispatches,
  scanSchedules,
  scans,
  sites,
} from "@agency-saas/db";
import { eq, sql } from "drizzle-orm";
import { closeDatabase, getDatabase } from "../src/database.js";
import {
  cancelInvalidQueuedScheduledScans,
  claimDueScheduledScans,
  initializeMissingScheduleCursors,
  recoverOrphanedRunningScans,
  clampScanSchedulesToPlans,
} from "../src/scan-scheduler.js";

const describeDatabase =
  process.env.RUN_DB_INTEGRATION === "1" ? describe : describe.skip;

afterAll(async () => {
  await closeDatabase();
});

async function createFixture(options?: {
  nextRunAt?: Date | null;
  enabled?: boolean;
}) {
  const { db } = getDatabase();
  const organizationId = randomUUID();
  const siteId = randomUUID();
  const scheduleId = randomUUID();

  await db.insert(organizations).values({
    id: organizationId,
    name: "Scheduled scan test",
  });
  await db.insert(sites).values({
    id: siteId,
    organizationId,
    name: "Scheduled target",
    canonicalUrl: "https://example.com/",
    status: "active",
    verifiedAt: new Date(),
    ownershipTokenHash: "a".repeat(64),
    ownershipRecordName: "_agency-monitor.example.com",
    ownershipOrigin: "https://example.com",
    ownershipGeneration: randomUUID(),
    ownershipVerifiedAt: new Date("2026-01-01T00:00:00.000Z"),
    ownershipRevalidatedAt: new Date("2026-01-01T00:00:00.000Z"),
    ownershipExpiresAt: new Date(Date.now() + 365 * 86400000),
  });
  await db.insert(scanSchedules).values({
    id: scheduleId,
    organizationId,
    siteId,
    enabled: options?.enabled ?? true,
    dayOfWeek: 1,
    minuteOfDay: 9 * 60,
    timeZone: "Europe/Paris",
    nextRunAt: options?.nextRunAt,
  });

  return { organizationId, siteId, scheduleId };
}

async function deleteFixture(organizationId: string) {
  const { db } = getDatabase();
  await db.delete(organizations).where(eq(organizations.id, organizationId));
}
describeDatabase("scheduled scan coordinator persistence", () => {
  it("suspends excess seats on downgrade and advances the cursor without deleting schedules", async () => {
    const { db } = getDatabase();
    const now = new Date("2026-09-22T08:00:00Z");
    const fixture = await createFixture({
      nextRunAt: new Date(now.getTime() - 1000),
    });
    vi.stubEnv("WEBPROBE_HOSTED_PLANS", "1");
    try {
      await db.insert(sites).values({
        organizationId: fixture.organizationId,
        name: "First",
        canonicalUrl: "https://first.example/",
        createdAt: new Date("2020-01-01"),
      });
      const result = await claimDueScheduledScans(now);
      expect(result.created).toHaveLength(0);
      const [row] = await db
        .select()
        .from(scanSchedules)
        .where(eq(scanSchedules.id, fixture.scheduleId));
      expect(row?.enabled).toBe(true);
      expect(row?.nextRunAt?.getTime()).toBeGreaterThan(now.getTime());
    } finally {
      vi.unstubAllEnvs();
      await deleteFixture(fixture.organizationId);
    }
  });
  it("claims one due occurrence once across concurrent schedulers", async () => {
    const { db } = getDatabase();
    const now = new Date("2026-09-22T08:00:00.000Z");
    const dueAt = new Date("2026-09-22T07:55:00.000Z");
    const fixture = await createFixture({ nextRunAt: dueAt });

    try {
      const results = await Promise.all([
        claimDueScheduledScans(now),
        claimDueScheduledScans(now),
      ]);

      expect(
        results.reduce((total, result) => total + result.created.length, 0),
      ).toBe(1);

      const persisted = await db
        .select({
          id: scans.id,
          trigger: scans.trigger,
          scheduleId: scans.scheduleId,
          scheduledFor: scans.scheduledFor,
          status: scans.status,
        })
        .from(scans)
        .where(eq(scans.siteId, fixture.siteId));

      expect(persisted).toHaveLength(1);
      expect(persisted[0]).toMatchObject({
        trigger: "scheduled",
        scheduleId: fixture.scheduleId,
        scheduledFor: dueAt,
        status: "queued",
      });

      const [dispatch] = await db
        .select({ status: scanDispatches.status })
        .from(scanDispatches)
        .where(eq(scanDispatches.scanId, persisted[0]!.id));
      expect(dispatch?.status).toBe("pending");

      const [schedule] = await db
        .select({ nextRunAt: scanSchedules.nextRunAt })
        .from(scanSchedules)
        .where(eq(scanSchedules.id, fixture.scheduleId));
      expect(schedule?.nextRunAt?.getTime()).toBeGreaterThan(dueAt.getTime());
    } finally {
      await deleteFixture(fixture.organizationId);
    }
  });

  it("advances a due schedule without creating a second active scan", async () => {
    const { db } = getDatabase();
    const now = new Date("2026-09-22T08:00:00.000Z");
    const dueAt = new Date("2026-09-22T07:55:00.000Z");
    const fixture = await createFixture({ nextRunAt: dueAt });

    try {
      await db.insert(scans).values({
        organizationId: fixture.organizationId,
        siteId: fixture.siteId,
        trigger: "manual",
        status: "queued",
      });

      const result = await claimDueScheduledScans(now);
      expect(result).toMatchObject({ due: 1, skipped: 1 });
      expect(result.created).toHaveLength(0);
      const scheduledRows = await db
        .select({ id: scans.id })
        .from(scans)
        .where(eq(scans.trigger, "scheduled"));
      expect(scheduledRows).toHaveLength(0);

      const [schedule] = await db
        .select({ nextRunAt: scanSchedules.nextRunAt })
        .from(scanSchedules)
        .where(eq(scanSchedules.id, fixture.scheduleId));
      expect(schedule?.nextRunAt?.getTime()).toBeGreaterThan(dueAt.getTime());
    } finally {
      await deleteFixture(fixture.organizationId);
    }
  });

  it("cancels queued work when its schedule becomes disabled", async () => {
    const { db } = getDatabase();
    const fixture = await createFixture({
      nextRunAt: new Date("2026-09-29T07:00:00.000Z"),
    });

    try {
      const [scan] = await db
        .insert(scans)
        .values({
          organizationId: fixture.organizationId,
          siteId: fixture.siteId,
          trigger: "scheduled",
          scheduleId: fixture.scheduleId,
          scheduledFor: new Date("2026-09-22T07:55:00.000Z"),
          status: "queued",
        })
        .returning({ id: scans.id });

      await db
        .update(scanSchedules)
        .set({ enabled: false, nextRunAt: null })
        .where(eq(scanSchedules.id, fixture.scheduleId));

      expect(await cancelInvalidQueuedScheduledScans()).toBe(1);

      const [persisted] = await db
        .select({ status: scans.status, summary: scans.summary })
        .from(scans)
        .where(eq(scans.id, scan!.id));
      expect(persisted?.status).toBe("cancelled");
      expect(persisted?.summary).toMatchObject({
        cancellation: { code: "scheduled-context-invalid" },
      });
    } finally {
      await deleteFixture(fixture.organizationId);
    }
  });

  it("initializes legacy enabled schedules without firing them immediately", async () => {
    const { db } = getDatabase();
    const now = new Date("2026-09-22T08:00:00.000Z");
    const fixture = await createFixture({ nextRunAt: null });

    try {
      expect(await initializeMissingScheduleCursors(now)).toBe(1);

      const [schedule] = await db
        .select({ nextRunAt: scanSchedules.nextRunAt })
        .from(scanSchedules)
        .where(eq(scanSchedules.id, fixture.scheduleId));
      expect(schedule?.nextRunAt?.getTime()).toBeGreaterThan(now.getTime());

      const siteScans = await db
        .select({ id: scans.id })
        .from(scans)
        .where(eq(scans.siteId, fixture.siteId));
      expect(siteScans).toHaveLength(0);
    } finally {
      await deleteFixture(fixture.organizationId);
    }
  });

  it("recovers orphaned scheduled and manual scans through the same outbox path", async () => {
    const { db } = getDatabase();
    const now = new Date("2026-09-22T08:00:00.000Z");
    const staleStartedAt = new Date("2026-09-22T07:30:00.000Z");
    const fixture = await createFixture({
      nextRunAt: new Date("2026-09-29T07:00:00.000Z"),
    });

    try {
      const [scheduledScan] = await db
        .insert(scans)
        .values({
          organizationId: fixture.organizationId,
          siteId: fixture.siteId,
          trigger: "scheduled",
          scheduleId: fixture.scheduleId,
          scheduledFor: new Date("2026-09-22T07:00:00.000Z"),
          status: "running",
          startedAt: staleStartedAt,
        })
        .returning({ id: scans.id });

      const recovered = await recoverOrphanedRunningScans(
        async () => false,
        now,
      );
      expect(recovered).toEqual({
        checked: 1,
        recovered: 1,
        failed: 0,
        inspectionFailed: 0,
      });

      const [scheduledPersisted] = await db
        .select({ status: scans.status, startedAt: scans.startedAt })
        .from(scans)
        .where(eq(scans.id, scheduledScan!.id));
      expect(scheduledPersisted).toEqual({
        status: "queued",
        startedAt: null,
      });

      await db.delete(scans).where(eq(scans.id, scheduledScan!.id));

      const [manualScan] = await db
        .insert(scans)
        .values({
          organizationId: fixture.organizationId,
          siteId: fixture.siteId,
          trigger: "manual",
          status: "running",
          startedAt: staleStartedAt,
        })
        .returning({ id: scans.id });

      const failed = await recoverOrphanedRunningScans(async () => false, now);
      expect(failed).toEqual({
        checked: 1,
        recovered: 1,
        failed: 0,
        inspectionFailed: 0,
      });

      const [manualPersisted] = await db
        .select({ status: scans.status, startedAt: scans.startedAt })
        .from(scans)
        .where(eq(scans.id, manualScan!.id));
      expect(manualPersisted).toEqual({
        status: "queued",
        startedAt: null,
      });

      const [manualDispatch] = await db
        .select({
          status: scanDispatches.status,
          lastErrorCode: scanDispatches.lastErrorCode,
        })
        .from(scanDispatches)
        .where(eq(scanDispatches.scanId, manualScan!.id));
      expect(manualDispatch).toEqual({
        status: "pending",
        lastErrorCode: "stale-worker-job",
      });
    } finally {
      await deleteFixture(fixture.organizationId);
    }
  });

  it.each([
    ["failed", "stale-worker-job-failed"],
    ["completed", "stale-worker-job-completed-with-running-scan"],
  ] as const)(
    "terminalizes a stale V2 scan when its retained BullMQ job is %s",
    async (jobState, errorCode) => {
      const { db } = getDatabase();
      const now = new Date("2026-09-22T08:00:00.000Z");
      const staleStartedAt = new Date("2026-09-22T07:30:00.000Z");
      const fixture = await createFixture({
        nextRunAt: new Date("2026-09-29T07:00:00.000Z"),
      });

      try {
        const [scan] = await db
          .insert(scans)
          .values({
            organizationId: fixture.organizationId,
            siteId: fixture.siteId,
            trigger: "manual",
            status: "running",
            startedAt: staleStartedAt,
          })
          .returning({ id: scans.id });
        if (!scan) throw new Error("fixture V2 scan creation failed");

        await db.insert(scanDispatches).values({
          scanId: scan.id,
          status: "dispatched",
          dispatchedAt: staleStartedAt,
        });
        await db.insert(scanAttempts).values({
          scanId: scan.id,
          attemptNumber: 1,
          status: "running",
          startedAt: staleStartedAt,
        });

        const result = await recoverOrphanedRunningScans(
          async () => jobState,
          now,
        );
        expect(result).toEqual({
          checked: 1,
          recovered: 0,
          failed: 1,
          inspectionFailed: 0,
        });

        const [persisted] = await db
          .select({ status: scans.status, summary: scans.summary })
          .from(scans)
          .where(eq(scans.id, scan.id));
        expect(persisted?.status).toBe("failed");
        expect(persisted?.summary).toMatchObject({
          error: { code: errorCode },
        });

        const [attempt] = await db
          .select({
            status: scanAttempts.status,
            retryable: scanAttempts.retryable,
            errorCode: scanAttempts.errorCode,
          })
          .from(scanAttempts)
          .where(eq(scanAttempts.scanId, scan.id));
        expect(attempt).toEqual({
          status: "failed",
          retryable: false,
          errorCode,
        });

        const [dispatch] = await db
          .select({
            status: scanDispatches.status,
            lastErrorCode: scanDispatches.lastErrorCode,
          })
          .from(scanDispatches)
          .where(eq(scanDispatches.scanId, scan.id));
        expect(dispatch).toEqual({
          status: "failed",
          lastErrorCode: errorCode,
        });
      } finally {
        await deleteFixture(fixture.organizationId);
      }
    },
  );

  it("fails a repeatedly orphaned scan after the recovery budget is exhausted", async () => {
    const { db } = getDatabase();
    const now = new Date("2026-09-22T08:00:00.000Z");
    const fixture = await createFixture({
      nextRunAt: new Date("2026-09-29T07:00:00.000Z"),
    });

    try {
      const [scan] = await db
        .insert(scans)
        .values({
          organizationId: fixture.organizationId,
          siteId: fixture.siteId,
          trigger: "manual",
          status: "running",
          startedAt: new Date("2026-09-22T07:30:00.000Z"),
        })
        .returning({ id: scans.id });
      if (!scan) throw new Error("fixture scan creation failed");

      await db.insert(scanDispatches).values({
        scanId: scan.id,
        status: "dispatched",
        dispatchedAt: new Date("2026-09-22T07:30:00.000Z"),
      });
      await db.insert(scanAttempts).values(
        Array.from({ length: 5 }, (_, index) => ({
          scanId: scan.id,
          attemptNumber: index + 1,
          status: "retrying" as const,
          retryable: true,
          errorCode: "worker-stalled",
          completedAt: new Date("2026-09-22T07:31:00.000Z"),
        })),
      );

      const result = await recoverOrphanedRunningScans(async () => false, now);
      expect(result).toEqual({
        checked: 1,
        recovered: 0,
        failed: 1,
        inspectionFailed: 0,
      });

      const [persisted] = await db
        .select({ status: scans.status, summary: scans.summary })
        .from(scans)
        .where(eq(scans.id, scan.id));
      expect(persisted?.status).toBe("failed");
      expect(persisted?.summary).toMatchObject({
        error: { code: "stale-worker-recovery-exhausted" },
      });

      const [dispatch] = await db
        .select({
          status: scanDispatches.status,
          lastErrorCode: scanDispatches.lastErrorCode,
        })
        .from(scanDispatches)
        .where(eq(scanDispatches.scanId, scan.id));
      expect(dispatch).toEqual({
        status: "failed",
        lastErrorCode: "stale-worker-recovery-exhausted",
      });
    } finally {
      await deleteFixture(fixture.organizationId);
    }
  });

  it("fails a stale Deep scan when a retained BullMQ job is failed before lease acquisition", async () => {
    const { db } = getDatabase();
    const now = new Date("2026-09-22T08:00:00.000Z");
    const fixture = await createFixture({
      nextRunAt: new Date("2026-09-29T07:00:00.000Z"),
    });

    try {
      const [scan] = await db
        .insert(scans)
        .values({
          organizationId: fixture.organizationId,
          siteId: fixture.siteId,
          trigger: "manual",
          scanMode: "verified_deep_audit",
          status: "running",
          startedAt: new Date("2026-09-22T07:30:00.000Z"),
          summary: { internalDeepWorker: true },
        })
        .returning({ id: scans.id });
      if (!scan) throw new Error("fixture Deep scan creation failed");

      const result = await recoverOrphanedRunningScans(
        async () => "failed",
        now,
      );
      expect(result).toEqual({
        checked: 1,
        recovered: 0,
        failed: 1,
        inspectionFailed: 0,
      });

      const [persisted] = await db
        .select({ status: scans.status, summary: scans.summary })
        .from(scans)
        .where(eq(scans.id, scan.id));
      expect(persisted?.status).toBe("failed");
      expect(persisted?.summary).toMatchObject({
        deepError: { code: "deep-worker-job-failed" },
      });

      expect(
        await db
          .select()
          .from(scanDispatches)
          .where(eq(scanDispatches.scanId, scan.id)),
      ).toHaveLength(0);
    } finally {
      await deleteFixture(fixture.organizationId);
    }
  });

  it("does not reconcile a stale Deep scan while its PostgreSQL lease is current", async () => {
    const { db } = getDatabase();
    const now = new Date("2026-09-22T08:00:00.000Z");
    const fixture = await createFixture({
      nextRunAt: new Date("2026-09-29T07:00:00.000Z"),
    });

    try {
      const [scan] = await db
        .insert(scans)
        .values({
          organizationId: fixture.organizationId,
          siteId: fixture.siteId,
          trigger: "manual",
          scanMode: "verified_deep_audit",
          status: "running",
          startedAt: new Date("2026-09-22T07:30:00.000Z"),
          summary: { internalDeepWorker: true },
        })
        .returning({ id: scans.id });
      if (!scan) throw new Error("fixture Deep scan creation failed");

      await db.insert(scanAttempts).values({
        scanId: scan.id,
        attemptNumber: 1,
        status: "running",
        leaseToken: randomUUID(),
        leaseUntil: new Date(Date.now() + 60_000),
      });

      const result = await recoverOrphanedRunningScans(
        async () => "failed",
        now,
      );
      expect(result).toEqual({
        checked: 1,
        recovered: 0,
        failed: 0,
        inspectionFailed: 0,
      });

      const [persisted] = await db
        .select({ status: scans.status })
        .from(scans)
        .where(eq(scans.id, scan.id));
      expect(persisted?.status).toBe("running");

      const [attempt] = await db
        .select({ status: scanAttempts.status })
        .from(scanAttempts)
        .where(eq(scanAttempts.scanId, scan.id));
      expect(attempt?.status).toBe("running");
    } finally {
      await deleteFixture(fixture.organizationId);
    }
  });

  it("terminalizes a Deep crash with a missing job after its lease expires", async () => {
    const { db } = getDatabase();
    const now = new Date("2026-09-22T08:00:00.000Z");
    const fixture = await createFixture({
      nextRunAt: new Date("2026-09-29T07:00:00.000Z"),
    });

    try {
      const [scan] = await db
        .insert(scans)
        .values({
          organizationId: fixture.organizationId,
          siteId: fixture.siteId,
          trigger: "manual",
          scanMode: "verified_deep_audit",
          status: "running",
          startedAt: new Date("2026-09-22T07:30:00.000Z"),
          summary: { internalDeepWorker: true },
        })
        .returning({ id: scans.id });
      if (!scan) throw new Error("fixture Deep scan creation failed");

      await db.insert(scanAttempts).values({
        scanId: scan.id,
        attemptNumber: 1,
        status: "running",
        leaseToken: randomUUID(),
        leaseUntil: new Date(Date.now() - 60_000),
      });

      const result = await recoverOrphanedRunningScans(
        async () => "missing",
        now,
      );
      expect(result).toEqual({
        checked: 1,
        recovered: 0,
        failed: 1,
        inspectionFailed: 0,
      });

      const [persisted] = await db
        .select({ status: scans.status, summary: scans.summary })
        .from(scans)
        .where(eq(scans.id, scan.id));
      expect(persisted?.status).toBe("failed");
      expect(persisted?.summary).toMatchObject({
        deepError: { code: "deep-worker-job-missing" },
      });

      const [attempt] = await db
        .select({
          status: scanAttempts.status,
          retryable: scanAttempts.retryable,
          errorCode: scanAttempts.errorCode,
          leaseUntil: scanAttempts.leaseUntil,
        })
        .from(scanAttempts)
        .where(eq(scanAttempts.scanId, scan.id));
      expect(attempt).toEqual({
        status: "failed",
        retryable: false,
        errorCode: "deep-worker-job-missing",
        leaseUntil: null,
      });
    } finally {
      await deleteFixture(fixture.organizationId);
    }
  });

  it("terminalizes exhausted Deep attempts without creating a V2 dispatch", async () => {
    const { db } = getDatabase();
    const now = new Date("2026-09-22T08:00:00.000Z");
    const fixture = await createFixture({
      nextRunAt: new Date("2026-09-29T07:00:00.000Z"),
    });

    try {
      const [scan] = await db
        .insert(scans)
        .values({
          organizationId: fixture.organizationId,
          siteId: fixture.siteId,
          trigger: "manual",
          scanMode: "verified_deep_audit",
          status: "running",
          startedAt: new Date("2026-09-22T07:30:00.000Z"),
          summary: { internalDeepWorker: true },
        })
        .returning({ id: scans.id });
      if (!scan) throw new Error("fixture Deep scan creation failed");

      await db.insert(scanAttempts).values(
        Array.from({ length: 5 }, (_, index) => ({
          scanId: scan.id,
          attemptNumber: index + 1,
          status: "retrying" as const,
          retryable: true,
          errorCode: "deep-interrupted",
          completedAt: new Date("2026-09-22T07:31:00.000Z"),
        })),
      );

      const result = await recoverOrphanedRunningScans(
        async () => "failed",
        now,
      );
      expect(result).toEqual({
        checked: 1,
        recovered: 0,
        failed: 1,
        inspectionFailed: 0,
      });

      const [persisted] = await db
        .select({ status: scans.status, summary: scans.summary })
        .from(scans)
        .where(eq(scans.id, scan.id));
      expect(persisted?.status).toBe("failed");
      expect(persisted?.summary).toMatchObject({
        deepError: { code: "deep-worker-job-failed" },
      });
      expect(
        await db
          .select()
          .from(scanDispatches)
          .where(eq(scanDispatches.scanId, scan.id)),
      ).toHaveLength(0);
    } finally {
      await deleteFixture(fixture.organizationId);
    }
  });

  it("advances a batch-size-1 cursor past a clock_timestamp Deep row", async () => {
    const { db } = getDatabase();
    const fixture = await createFixture({
      nextRunAt: new Date(Date.now() + 7 * 24 * 60 * 60_000),
    });

    try {
      await db.insert(scans).values({
        organizationId: fixture.organizationId,
        siteId: fixture.siteId,
        trigger: "manual",
        scanMode: "verified_deep_audit",
        status: "running",
        startedAt: sql<Date>`clock_timestamp() - interval '30 minutes'`,
        summary: { internalDeepWorker: true },
      });

      const result = await recoverOrphanedRunningScans(
        async () => "waiting",
        new Date(),
        15 * 60_000,
        1,
      );

      expect(result).toEqual({
        checked: 1,
        recovered: 0,
        failed: 0,
        inspectionFailed: 0,
      });
    } finally {
      await deleteFixture(fixture.organizationId);
    }
  });

  it("continues stale Deep reconciliation beyond a full pending page", async () => {
    const { db } = getDatabase();
    const now = new Date("2026-09-22T08:00:00.000Z");
    const organizationId = randomUUID();
    const siteIds = Array.from({ length: 101 }, () => randomUUID());
    const startedBase = new Date("2026-09-22T07:00:00.000Z").getTime();

    await db.insert(organizations).values({
      id: organizationId,
      name: "Deep recovery pagination test",
    });
    await db.insert(sites).values(
      siteIds.map((id, index) => ({
        id,
        organizationId,
        name: `Deep recovery target ${index + 1}`,
        canonicalUrl: `https://deep-${index + 1}.example.com/`,
        status: "active" as const,
        verifiedAt: now,
      })),
    );

    try {
      const inserted = await db
        .insert(scans)
        .values(
          siteIds.map((siteId, index) => ({
            organizationId,
            siteId,
            trigger: "manual" as const,
            scanMode: "verified_deep_audit" as const,
            status: "running" as const,
            startedAt: new Date(startedBase + index),
            summary: { internalDeepWorker: true },
          })),
        )
        .returning({ id: scans.id });

      const target = inserted.at(-1);
      if (!target) throw new Error("pagination target was not created");

      const result = await recoverOrphanedRunningScans(
        async (scanId) => (scanId === target.id ? "failed" : "waiting"),
        now,
        15 * 60_000,
        100,
      );

      expect(result).toEqual({
        checked: 101,
        recovered: 0,
        failed: 1,
        inspectionFailed: 0,
      });

      const [targetPersisted] = await db
        .select({ status: scans.status, summary: scans.summary })
        .from(scans)
        .where(eq(scans.id, target.id));
      expect(targetPersisted?.status).toBe("failed");
      expect(targetPersisted?.summary).toMatchObject({
        deepError: { code: "deep-worker-job-failed" },
      });

      const [firstPersisted] = await db
        .select({ status: scans.status })
        .from(scans)
        .where(eq(scans.id, inserted[0]!.id));
      expect(firstPersisted?.status).toBe("running");
    } finally {
      await db
        .delete(organizations)
        .where(eq(organizations.id, organizationId));
    }
  });

  it("leaves stale running scans untouched when Redis inspection fails", async () => {
    const { db } = getDatabase();
    const now = new Date("2026-09-22T08:00:00.000Z");
    const fixture = await createFixture({
      nextRunAt: new Date("2026-09-29T07:00:00.000Z"),
    });

    try {
      const [scan] = await db
        .insert(scans)
        .values({
          organizationId: fixture.organizationId,
          siteId: fixture.siteId,
          trigger: "manual",
          status: "running",
          startedAt: new Date("2026-09-22T07:30:00.000Z"),
        })
        .returning({ id: scans.id });

      const result = await recoverOrphanedRunningScans(async () => {
        throw new Error("redis unavailable");
      }, now);
      expect(result).toEqual({
        checked: 1,
        recovered: 0,
        failed: 0,
        inspectionFailed: 1,
      });

      const [persisted] = await db
        .select({ status: scans.status })
        .from(scans)
        .where(eq(scans.id, scan!.id));
      expect(persisted?.status).toBe("running");
    } finally {
      await deleteFixture(fixture.organizationId);
    }
  });

  it("uses PostgreSQL timezone rules across DST transitions", async () => {
    const { client } = getDatabase();
    const spring = await client.unsafe<{ next_run: Date }[]>(
      "select public.next_weekly_scan_run(7, 150, 'Europe/Paris', '2027-03-27T12:00:00Z'::timestamptz) as next_run",
    );
    const autumn = await client.unsafe<{ next_run: Date }[]>(
      "select public.next_weekly_scan_run(7, 150, 'Europe/Paris', '2026-10-24T12:00:00Z'::timestamptz) as next_run",
    );

    expect(new Date(String(spring[0]?.next_run)).toISOString()).toBe(
      "2027-03-28T01:30:00.000Z",
    );
    expect(new Date(String(autumn[0]?.next_run)).toISOString()).toBe(
      "2026-10-25T01:30:00.000Z",
    );
  });

  it("computes daily and monthly next runs from the calendar, without drift", async () => {
    const { client } = getDatabase();
    const daily = await client.unsafe<{ next_run: Date }[]>(
      "select public.next_daily_scan_run(540, 'Europe/Paris', '2026-09-22T08:00:00Z'::timestamptz) as next_run",
    );
    const monthly = await client.unsafe<{ next_run: Date }[]>(
      "select public.next_monthly_scan_run(31, 540, 'Europe/Paris', '2026-02-01T08:00:00Z'::timestamptz) as next_run",
    );
    const monthlyAfter = await client.unsafe<{ next_run: Date }[]>(
      "select public.next_monthly_scan_run(31, 540, 'Europe/Paris', '2026-02-28T10:00:00Z'::timestamptz) as next_run",
    );

    expect(new Date(String(daily[0]?.next_run)).toISOString()).toBe(
      "2026-09-23T07:00:00.000Z",
    );
    expect(new Date(String(monthly[0]?.next_run)).toISOString()).toBe(
      "2026-02-28T08:00:00.000Z",
    );
    expect(new Date(String(monthlyAfter[0]?.next_run)).toISOString()).toBe(
      "2026-03-31T07:00:00.000Z",
    );
  });

  it("clamps a daily schedule to weekly after a free downgrade", async () => {
    const { db } = getDatabase();
    const now = new Date("2026-09-22T08:00:00Z");
    const fixture = await createFixture({
      nextRunAt: new Date("2026-09-23T07:00:00Z"),
    });
    vi.stubEnv("WEBPROBE_HOSTED_PLANS", "1");
    try {
      await db
        .update(scanSchedules)
        .set({ frequency: "daily" })
        .where(eq(scanSchedules.id, fixture.scheduleId));
      expect(await clampScanSchedulesToPlans(now)).toBeGreaterThan(0);
      const [row] = await db
        .select()
        .from(scanSchedules)
        .where(eq(scanSchedules.id, fixture.scheduleId));
      expect(row?.frequency).toBe("weekly");
      expect(row?.nextRunAt?.getTime()).toBeGreaterThan(now.getTime());
    } finally {
      vi.unstubAllEnvs();
      await deleteFixture(fixture.organizationId);
    }
  });
});
