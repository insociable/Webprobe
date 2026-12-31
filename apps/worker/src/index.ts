import { config } from "dotenv";
import { Queue, UnrecoverableError, Worker, type JobsOptions } from "bullmq";
import pino from "pino";
import {
  SCAN_QUEUE_NAME,
  UPTIME_QUEUE_NAME,
  type ScanJob,
  type UptimeJob,
} from "@agency-saas/contracts";
import { closeDatabase, getDatabase } from "./database.js";
import { startArtifactCleanupCoordinator } from "./artifact-cleanup.js";
import { startStripeCustomerCleanupCoordinator } from "./stripe-customer-cleanup.js";
import { startNotificationDeliveryCoordinator } from "./notification-delivery.js";
import { sendScanNotificationEmail } from "./notification-email.js";
import { startWorkerObservability } from "./observability.js";
import { startReportDeliveryCoordinator } from "./report-delivery.js";
import { startScanDispatchCoordinator } from "./scan-dispatch.js";
import { persistScanFailureForJob } from "./scan-persistence.js";
import {
  getPublicAuditRetentionPolicy,
  startPublicAuditRetentionCoordinator,
} from "./public-audit-retention.js";
import { processScanJobAttempt } from "./scan-processor.js";
import { parseRedisConnectionUrl } from "./redis-connection.js";
import {
  runInternalDeepWorkerJob,
  scanModeForWorkerJob,
} from "./internal-deep-worker.js";
import {
  beginScanAttempt,
  classifyScanError,
  completeScanAttempt,
  failScanAttempt,
  MAX_SCAN_EXECUTION_ATTEMPTS,
} from "./scan-retry.js";
import { startScheduledScanCoordinator } from "./scan-scheduler.js";
import {
  getVulnerabilitySyncPolicy,
  startVulnerabilitySyncCoordinator,
} from "./vulnerability-sync-coordinator.js";
import { startAlertDeliveryCoordinator } from "./uptime-alerts.js";
import { processUptimeJob } from "./uptime-processor.js";
import { startUptimeRetentionCoordinator } from "./uptime-retention.js";
import {
  startUptimeSchedulerCoordinator,
  uptimeJobId,
} from "./uptime-scheduler.js";

config({ path: new URL("../../../.env", import.meta.url) });
void getDatabase();

const logger = pino({ name: "scanner-worker" });
const redisConnection = parseRedisConnectionUrl(process.env.REDIS_URL);

const connection = {
  ...redisConnection,
  maxRetriesPerRequest: null,
};

const producerConnection = {
  ...connection,
  connectTimeout: 5_000,
  maxRetriesPerRequest: 1,
  enableOfflineQueue: false,
};

const scanQueue = new Queue<ScanJob>(SCAN_QUEUE_NAME, {
  connection: producerConnection,
});

const uptimeQueue = new Queue<UptimeJob>(UPTIME_QUEUE_NAME, {
  connection: producerConnection,
});

const scanJobOptions: JobsOptions = {
  attempts: MAX_SCAN_EXECUTION_ATTEMPTS,
  backoff: {
    type: "exponential",
    delay: 15_000,
  },
  removeOnComplete: {
    age: 24 * 60 * 60,
    count: 10_000,
  },
  removeOnFail: {
    age: 7 * 24 * 60 * 60,
    count: 10_000,
  },
};

const activeDeepJobs = new Set<AbortController>();

const worker = new Worker<ScanJob>(
  SCAN_QUEUE_NAME,
  async (job) => {
    // Route by the database mode before beginScanAttempt: the V2 attempt writer
    // does not understand Deep lease tokens and must never touch a Deep job.
    const route = await scanModeForWorkerJob(job.data);
    if (route.mode === "verified_deep_audit") {
      const controller = new AbortController();
      const configuredAttempts = job.opts.attempts ?? 1;
      activeDeepJobs.add(controller);
      try {
        const result = await runInternalDeepWorkerJob({
          payload: route.payload,
          attemptsMade: job.attemptsMade,
          configuredAttempts,
          signal: controller.signal,
        });
        logger.info({ jobId: job.id, ...result }, "internal Deep job finished");
        return result;
      } catch (error) {
        const errorCode =
          error instanceof Error &&
          "code" in error &&
          typeof error.code === "string"
            ? error.code
            : undefined;
        logger.warn(
          {
            jobId: job.id,
            scanId: route.payload.scanId,
            errorName: error instanceof Error ? error.name : "UnknownError",
            errorCode,
            attemptsMade: job.attemptsMade,
            configuredAttempts,
            aborted: controller.signal.aborted,
          },
          "internal Deep job failed",
        );
        throw error;
      } finally {
        activeDeepJobs.delete(controller);
      }
    }
    let attempt: Awaited<ReturnType<typeof beginScanAttempt>> | undefined;

    try {
      attempt = await beginScanAttempt(job.data.scanId);
      const result = await processScanJobAttempt(job.data);

      try {
        await completeScanAttempt(attempt);
      } catch (error) {
        logger.error(
          {
            jobId: job.id,
            scanId: job.data.scanId,
            errorName: error instanceof Error ? error.name : "UnknownError",
          },
          "scan attempt completion history update failed",
        );
      }

      logger.info(
        {
          jobId: job.id,
          scanId: result.scanId,
          attemptNumber: attempt.attemptNumber,
          status: result.status,
          statusCode: result.http.ok ? result.http.statusCode : undefined,
          failureKind: result.http.ok ? undefined : result.http.error.kind,
          redirects: result.http.redirects.length,
          pagesVisited: result.pagesVisited,
          findings: result.findings.length,
          screenshotStored: result.screenshotStored,
        },
        "scan completed",
      );

      return result;
    } catch (error) {
      const classification = classifyScanError(error);
      const configuredAttempts = job.opts.attempts ?? 1;
      const currentBullAttempt = job.attemptsMade + 1;
      const willRetry =
        classification.retryable && currentBullAttempt < configuredAttempts;

      if (attempt) {
        try {
          await failScanAttempt(attempt, classification, !willRetry);
        } catch (historyError) {
          logger.error(
            {
              jobId: job.id,
              scanId: job.data.scanId,
              errorName:
                historyError instanceof Error
                  ? historyError.name
                  : "UnknownError",
            },
            "scan attempt failure history update failed",
          );
        }
      }

      if (!willRetry) {
        try {
          await persistScanFailureForJob(job.data, error);
        } catch (persistenceError) {
          logger.error(
            {
              jobId: job.id,
              scanId: job.data.scanId,
              errorName:
                persistenceError instanceof Error
                  ? persistenceError.name
                  : "UnknownError",
            },
            "terminal scan failure persistence failed",
          );
        }
      }

      logger.warn(
        {
          jobId: job.id,
          scanId: job.data.scanId,
          attemptNumber: attempt?.attemptNumber,
          bullAttempt: currentBullAttempt,
          retryable: classification.retryable,
          willRetry,
          errorCode: classification.code,
        },
        willRetry ? "scan attempt will retry" : "scan attempt terminal",
      );

      if (!classification.retryable) {
        throw new UnrecoverableError(classification.code);
      }
      throw error;
    }
  },
  {
    connection,
    concurrency: 2,
    maxStalledCount: 2,
    stalledInterval: 30_000,
  },
);

worker.on("completed", (job) => {
  logger.info({ jobId: job.id }, "scan job completed");
});

worker.on("failed", (job, error) => {
  const errorCode =
    "code" in error && typeof error.code === "string" ? error.code : undefined;

  logger.error(
    {
      jobId: job?.id,
      errorName: error.name,
      errorCode,
      attemptsMade: job?.attemptsMade,
    },
    "scan job failed",
  );
});

const enqueueScan = async (payload: ScanJob) => {
  await scanQueue.add("scan", payload, {
    ...scanJobOptions,
    jobId: payload.scanId,
  });
};

const inspectScanJob = async (scanId: string) => {
  const job = await scanQueue.getJob(scanId);
  return job ? await job.getState() : ("missing" as const);
};

const hasScanJob = async (scanId: string) =>
  (await inspectScanJob(scanId)) !== "missing";

const dispatchCoordinator = startScanDispatchCoordinator({
  logger,
  enqueue: enqueueScan,
  hasJob: hasScanJob,
});

const schedulerCoordinator = startScheduledScanCoordinator({
  logger,
  hasJob: inspectScanJob,
});

const notificationCoordinator = startNotificationDeliveryCoordinator({
  logger,
  sender: sendScanNotificationEmail,
});

const reportDeliveryCoordinator = startReportDeliveryCoordinator({
  logger,
});

const observabilityCoordinator = startWorkerObservability({
  queue: scanQueue,
  logger,
});

const artifactCleanupCoordinator = startArtifactCleanupCoordinator({ logger });
const stripeCustomerCleanupCoordinator = startStripeCustomerCleanupCoordinator({
  logger,
});

const publicAuditRetentionPolicy = getPublicAuditRetentionPolicy();
const publicAuditRetentionCoordinator = startPublicAuditRetentionCoordinator({
  logger,
  policy: publicAuditRetentionPolicy,
});

const vulnerabilitySyncPolicy = getVulnerabilitySyncPolicy();
const vulnerabilitySyncCoordinator = startVulnerabilitySyncCoordinator({
  logger,
  policy: vulnerabilitySyncPolicy,
});

const uptimeWorker = new Worker<UptimeJob>(
  UPTIME_QUEUE_NAME,
  async (job) => processUptimeJob(job.data),
  {
    connection,
    concurrency: 4,
    maxStalledCount: 2,
    stalledInterval: 30_000,
  },
);

uptimeWorker.on("failed", (job, error) => {
  logger.warn(
    {
      jobId: job?.id,
      errorName: error.name,
    },
    "uptime job failed",
  );
});

const uptimeScheduler = startUptimeSchedulerCoordinator({
  logger,
  enqueue: async (payload) => {
    await uptimeQueue.add("uptime-check", payload, {
      jobId: uptimeJobId(payload),
      removeOnComplete: { age: 3600, count: 5000 },
      removeOnFail: { age: 86400, count: 5000 },
      attempts: 2,
      backoff: { type: "exponential", delay: 5_000 },
    });
  },
  hasJob: async (jobId) => {
    const job = await uptimeQueue.getJob(jobId);
    if (!job) return false;
    const state = await job.getState();
    return state !== "completed" && state !== "failed";
  },
});

const alertDeliveryCoordinator = startAlertDeliveryCoordinator({ logger });
const uptimeRetentionCoordinator = startUptimeRetentionCoordinator({ logger });

async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, "stopping scanner worker");
  for (const controller of activeDeepJobs) controller.abort();
  await observabilityCoordinator.stop();
  await artifactCleanupCoordinator.stop();
  await stripeCustomerCleanupCoordinator.stop();
  await publicAuditRetentionCoordinator.stop();
  await vulnerabilitySyncCoordinator.stop();
  await schedulerCoordinator.stop();
  await uptimeScheduler.stop();
  await alertDeliveryCoordinator.stop();
  await uptimeRetentionCoordinator.stop();
  await dispatchCoordinator.stop();
  await notificationCoordinator.stop();
  await reportDeliveryCoordinator.stop();
  await uptimeWorker.close();
  await worker.close();
  await uptimeQueue.close();
  await scanQueue.close();
  await closeDatabase();
  process.exitCode = 0;
}

process.once("SIGINT", () => {
  void shutdown("SIGINT");
});

process.once("SIGTERM", () => {
  void shutdown("SIGTERM");
});

logger.info(
  {
    queue: SCAN_QUEUE_NAME,
    uptimeQueue: UPTIME_QUEUE_NAME,
    attempts: MAX_SCAN_EXECUTION_ATTEMPTS,
    publicAuditRetentionDays: publicAuditRetentionPolicy.retentionDays,
    publicAuditRetentionBatchSize: publicAuditRetentionPolicy.batchSize,
    publicAuditRetentionIntervalMs: publicAuditRetentionPolicy.intervalMs,
    vulnerabilitySyncEnabled: vulnerabilitySyncPolicy.enabled,
    vulnerabilitySyncIntervalMs: vulnerabilitySyncPolicy.intervalMs,
    vulnerabilitySyncRunOnStart: vulnerabilitySyncPolicy.runOnStart,
  },
  "scanner worker ready",
);
