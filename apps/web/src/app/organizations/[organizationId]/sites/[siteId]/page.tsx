import { OrganizationReadSchema, SiteReadSchema } from "@agency-saas/contracts";
import Link from "next/link";
import { notFound } from "next/navigation";
import { WorkspaceShell } from "@/components/product-shell";
import { ScanStatusRefresher } from "@/components/scan-status-refresher";
import { SiteVulnerabilityOverview } from "@/components/site-vulnerability-overview";
import { requireCurrentSession } from "@/lib/current-session";
import { getSiteScanHistory } from "@/lib/scan-history";
import { OrganizationAccessError } from "@/lib/organization-site-service";
import { getScanScheduleForSite } from "@/lib/scan-schedule";
import { getMonitoringState } from "@/lib/monitoring-state";
import { hasCurrentSiteOwnershipProof } from "@agency-saas/security";
import { getSiteVulnerabilityOverview } from "@/lib/vulnerability-intelligence";
import { ManualScanButton } from "../../manual-scan-button";
import { PublicAuditButton } from "../../public-audit-button";
import { ScanSchedulePanel } from "./scan-schedule-panel";
import { AlertPreferencePanel } from "../../alert-preference-panel";
import { ReportBrandingPanel } from "../../report-branding-panel";
import { getThirdPartyOverview } from "@/lib/third-party-service";
import { ThirdPartyPanel } from "./third-party-panel";
import { getSiteAvailability } from "@/lib/uptime-monitor";
import { AvailabilityPanel } from "./availability-panel";

type SitePageProps = {
  params: Promise<{
    organizationId: string;
    siteId: string;
  }>;
  searchParams: Promise<{ audit?: string }>;
};

const scanStatusLabels = {
  queued: "En file",
  running: "En cours",
  completed: "Terminé",
  failed: "Échec",
  cancelled: "Annulé",
} as const;

function formatDate(value: Date | null): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Europe/Paris",
  }).format(value);
}

function findingCount(summary: Record<string, unknown>): number | null {
  const value = summary.findingCount;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

async function loadSiteHistory(
  userId: string,
  organizationId: string,
  siteId: string,
) {
  try {
    return await getSiteScanHistory(userId, organizationId, siteId);
  } catch (error) {
    if (error instanceof OrganizationAccessError) {
      notFound();
    }
    throw error;
  }
}

async function loadSiteSchedule(
  userId: string,
  organizationId: string,
  siteId: string,
) {
  try {
    return await getScanScheduleForSite(userId, organizationId, siteId);
  } catch (error) {
    if (error instanceof OrganizationAccessError) {
      notFound();
    }
    throw error;
  }
}

async function loadVulnerabilityOverview(
  userId: string,
  organizationId: string,
  siteId: string,
) {
  try {
    return await getSiteVulnerabilityOverview(userId, organizationId, siteId);
  } catch (error) {
    if (error instanceof OrganizationAccessError) {
      notFound();
    }
    throw error;
  }
}

export default async function SitePage({
  params,
  searchParams,
}: SitePageProps) {
  const { organizationId, siteId } = await params;
  const { audit } = await searchParams;

  if (
    !OrganizationReadSchema.shape.id.safeParse(organizationId).success ||
    !SiteReadSchema.shape.id.safeParse(siteId).success
  ) {
    notFound();
  }

  const session = await requireCurrentSession();
  const history = await loadSiteHistory(
    session.user.id,
    organizationId,
    siteId,
  );

  if (!history) {
    notFound();
  }

  const [scheduleState, vulnerabilityOverview, thirdParties, availability] =
    await Promise.all([
      loadSiteSchedule(session.user.id, organizationId, siteId),
      loadVulnerabilityOverview(session.user.id, organizationId, siteId),
      getThirdPartyOverview(session.user.id, organizationId, siteId),
      getSiteAvailability(session.user.id, organizationId, siteId),
    ]);

  if (!vulnerabilityOverview) {
    notFound();
  }

  const activeScanEntry =
    history.scans.find(
      (scan) => scan.status === "queued" || scan.status === "running",
    ) ?? null;
  const activeScan = Boolean(activeScanEntry);
  const latestScan = history.scans[0] ?? null;
  const latestScanCompleted = latestScan?.status === "completed";
  const latestScanRetryable =
    !latestScan ||
    latestScan.status === "failed" ||
    latestScan.status === "cancelled";
  const canManage = history.access.role !== "member";
  const ownershipCurrent = hasCurrentSiteOwnershipProof(history.site);
  const monitoringState = getMonitoringState({
    status: history.site.status,
    verifiedAt: history.site.verifiedAt,
    ownershipCurrent,
    scheduleEnabled:
      history.included && (scheduleState?.schedule?.enabled ?? false),
  });

  const scanRows = history.scans.map((scan, index) => {
    const count = findingCount(scan.summary);
    const isActive = scan.status === "queued" || scan.status === "running";

    return (
      <Link
        key={scan.id}
        href={
          "/organizations/" +
          organizationId +
          "/sites/" +
          siteId +
          "/scans/" +
          scan.id
        }
        className="group grid gap-4 border-b border-[#242d40] px-1 py-5 transition last:border-b-0 hover:bg-[#0d121d] sm:grid-cols-[42px_1fr_150px_120px_auto] sm:items-center sm:px-4"
      >
        <span className="font-mono text-sm text-[#56627a]">
          {String(index + 1).padStart(2, "0")}
        </span>
        <div>
          <p className="font-medium text-[#e2e7f1]">
            {scan.scanMode === "public_audit"
              ? "Audit public"
              : scan.scanMode === "verified_deep_audit"
                ? "Audit approfondi"
                : scan.trigger === "manual"
                  ? "Monitoring manuel"
                  : "Monitoring planifié"}
          </p>
          <p className="mt-1 text-base text-[#68758c]">
            {formatDate(scan.queuedAt)}
          </p>
        </div>
        <div className="text-base text-[#8d98ad]">
          {count === null
            ? "Résultat en attente"
            : count + " constat" + (count > 1 ? "s" : "")}
        </div>
        <span className="inline-flex items-center gap-2 font-mono text-xs uppercase tracking-[0.1em] text-[#9aa6ba]">
          {isActive ? (
            <span className="size-1.5 animate-pulse rounded-sm bg-[#39c7ff]" />
          ) : null}
          {scanStatusLabels[scan.status]}
        </span>
        <span className="text-base font-semibold text-[#7685ff] transition group-hover:translate-x-1 group-hover:text-[#aab2ff]">
          {scan.status === "completed"
            ? "Rapport →"
            : isActive
              ? "Suivre →"
              : "Détail →"}
        </span>
      </Link>
    );
  });

  return (
    <WorkspaceShell trail={[{ label: history.site.name }]}>
      {!history.included && (
        <p role="status" className="am-panel mb-5 p-4">
          Aucun nouveau scan ne sera lancé pour ce site. La capacité de votre
          offre est dépassée.{" "}
          <Link className="underline" href="/abonnement">
            Voir mon offre
          </Link>
        </p>
      )}
      <ScanStatusRefresher
        active={activeScan}
        status={activeScanEntry?.status ?? latestScan?.status ?? "none"}
      />

      <section className="grid gap-7 border-b border-[#242d40] pb-9 lg:grid-cols-[1fr_auto] lg:items-end">
        <div>
          <p className="am-kicker">
            {monitoringState.key === "verification_required"
              ? "Site à auditer"
              : monitoringState.key === "paused"
                ? "Site en pause"
                : "Site vérifié"}
          </p>
          <h1 className="mt-4 text-4xl font-semibold tracking-[-0.045em] sm:text-5xl">
            {history.site.name}
          </h1>
          <p className="mt-3 break-all text-[#7f8a9f]">
            {history.site.canonicalUrl}
          </p>
          <div className="mt-4 flex items-center gap-2 text-base text-[#9ca7ba]">
            <span
              className={
                "size-2 rounded-sm " +
                (monitoringState.key === "active"
                  ? "bg-[#51d3a5]"
                  : monitoringState.key === "inactive" ||
                      monitoringState.key === "paused"
                    ? "bg-[#ffb45f]"
                    : "bg-[#6d7cff]")
              }
            />
            <span>
              <strong className="font-semibold text-[#dfe5f2]">
                {history.included ? monitoringState.label : "Hors quota"}
              </strong>
              <span className="ml-2 text-[#7f8a9f]">
                {history.included
                  ? monitoringState.detail
                  : "Le suivi est suspendu pour ce site."}
              </span>
            </span>
          </div>
        </div>

        <div
          hidden={!history.included}
          className={history.included ? "flex flex-wrap gap-3" : "hidden"}
        >
          {history.site.status === "pending_verification" &&
          latestScanRetryable &&
          !activeScan ? (
            <PublicAuditButton
              organizationId={organizationId}
              siteId={siteId}
              label={
                latestScan ? "Relancer l’audit public" : "Lancer l’audit public"
              }
            />
          ) : null}

          {history.site.status === "pending_verification" &&
          latestScanCompleted &&
          latestScan ? (
            <Link
              href={
                "/organizations/" +
                organizationId +
                "/sites/" +
                siteId +
                "/scans/" +
                latestScan.id
              }
              className="am-button-primary"
            >
              Voir le rapport
              <span aria-hidden="true">→</span>
            </Link>
          ) : null}

          {history.site.status !== "paused" &&
          !ownershipCurrent &&
          canManage ? (
            <Link
              href={
                "/organizations/" +
                organizationId +
                "/sites/" +
                siteId +
                "/verify"
              }
              className="am-button-secondary"
            >
              {history.site.verifiedAt
                ? "Revérifier le domaine"
                : "Activer le monitoring"}
            </Link>
          ) : null}

          {history.site.status === "pending_verification" &&
          latestScanCompleted &&
          !activeScan ? (
            <PublicAuditButton
              organizationId={organizationId}
              siteId={siteId}
              appearance="link"
              label="Relancer l’audit"
            />
          ) : null}

          {ownershipCurrent && canManage && !activeScan ? (
            <ManualScanButton
              deepMessage={history.deepMessage}
              organizationId={organizationId}
              siteId={siteId}
            />
          ) : null}
        </div>
      </section>

      {history.site.status === "pending_verification" ? (
        <section className="mt-7 border-l-2 border-[#6d7cff] bg-[#0f1421] p-5">
          <p className="font-mono text-xs font-semibold uppercase tracking-[0.14em] text-[#8793ff]">
            Monitoring verrouillé
          </p>
          <h2 className="mt-2 text-lg font-semibold">
            La vérification DNS débloque le suivi continu
          </h2>
          <p className="mt-2 max-w-3xl text-base leading-6 text-white/50">
            Tant que le domaine n’est pas vérifié, WebProbe reste en audit
            public one-shot. La validation active ensuite le planning, les
            alertes de monitoring et le partage de rapports. Les audits publics
            déjà réalisés restent associés au site et distincts du monitoring ;
            leur conservation suit la politique de rétention configurée.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {["Planning", "Alertes", "Partage de rapports"].map((item) => (
              <span
                key={item}
                className="rounded-md border border-[#303a50] bg-[#111827] px-2.5 py-1 font-mono text-xs uppercase tracking-[0.08em] text-[#aeb9cc]"
              >
                {item}
              </span>
            ))}
          </div>
        </section>
      ) : null}

      {audit === "deferred" ? (
        <section className="mt-7 border-l-2 border-amber-300/70 bg-amber-200/[0.05] p-5">
          <p className="font-semibold text-amber-100">Site créé.</p>
          <p className="mt-2 max-w-3xl text-base leading-6 text-amber-100/70">
            L’audit public n’a pas pu démarrer automatiquement, par exemple à
            cause d’un quota, d’un délai d’attente ou d’un scan déjà actif. Vous
            pouvez le relancer avec le bouton ci-dessus.
          </p>
        </section>
      ) : null}

      {activeScan ? (
        <section
          aria-live="polite"
          className="mt-7 grid gap-4 border-l-2 border-[#39c7ff] bg-[#0b141d] p-5 sm:grid-cols-[1fr_auto] sm:items-center"
        >
          <div>
            <div className="flex items-center gap-3">
              <span className="size-2 animate-pulse rounded-sm bg-[#39c7ff]" />
              <p className="font-semibold text-[#dff7ff]">Scan en cours</p>
            </div>
            <p className="mt-2 text-base text-[#7f96a6]">
              Le statut se met à jour automatiquement. Ouvrez le scan actif
              ci-dessous pour suivre sa progression.
            </p>
          </div>
          {activeScanEntry ? (
            <Link
              href={
                "/organizations/" +
                organizationId +
                "/sites/" +
                siteId +
                "/scans/" +
                activeScanEntry.id
              }
              className="text-base font-semibold text-[#65ccef] hover:text-[#a6eaff]"
            >
              Suivre le scan →
            </Link>
          ) : null}
        </section>
      ) : null}

      {availability ? (
        <AvailabilityPanel
          organizationId={organizationId}
          siteId={siteId}
          canManage={canManage}
          ownershipCurrent={availability.ownershipCurrent}
          allowedIntervals={availability.allowedIntervals}
          maxExtraUrls={availability.maxExtraUrls}
          planMinIntervalMinutes={availability.planMinIntervalMinutes}
          monitor={
            availability.monitor
              ? {
                  enabled: availability.monitor.enabled,
                  intervalMinutes: availability.monitor.intervalMinutes,
                  extraUrls: availability.monitor.extraUrls,
                  currentStatus: availability.monitor.currentStatus,
                  lastCheckAt:
                    availability.monitor.lastCheckAt?.toISOString() ?? null,
                  lastDurationMs: availability.monitor.lastDurationMs,
                  lastStatusCode: availability.monitor.lastStatusCode,
                  lastTlsDaysRemaining:
                    availability.monitor.lastTlsDaysRemaining,
                  lastFinalUrl: availability.monitor.lastFinalUrl,
                  mutedUntil:
                    availability.monitor.mutedUntil?.toISOString() ?? null,
                  maintenanceUntil:
                    availability.monitor.maintenanceUntil?.toISOString() ??
                    null,
                }
              : null
          }
          uptime24h={availability.uptime24h}
          uptime7d={availability.uptime7d}
          uptime30d={availability.uptime30d}
          avgResponseMs={availability.avgResponseMs}
          sparkline={availability.sparkline}
          incidents={availability.incidents.map((incident) => ({
            id: incident.id,
            status: incident.status,
            openedAt: incident.openedAt.toISOString(),
            closedAt: incident.closedAt?.toISOString() ?? null,
            lastErrorKind: incident.lastErrorKind,
            lastStatusCode: incident.lastStatusCode,
          }))}
        />
      ) : null}

      <ThirdPartyPanel
        rows={thirdParties}
        organizationId={organizationId}
        siteId={siteId}
        canManage={canManage}
      />

      <div className="py-10">
        <SiteVulnerabilityOverview
          observations={vulnerabilityOverview.observations}
          matches={vulnerabilityOverview.matches}
          organizationId={organizationId}
          siteId={siteId}
          canManage={canManage}
          hideReviewed
        />
      </div>

      <section className="pb-10">
        <div className="overflow-hidden border-y border-[#242d40]">
          <div className="flex items-center justify-between gap-4 px-1 py-5 font-semibold sm:px-4">
            <span>
              Historique des scans · {history.scans.length}
              {history.plan === "free"
                ? " (30 jours, 100 derniers)"
                : history.plan === "pro"
                  ? " (6 mois, 200 derniers)"
                  : ""}
            </span>
            {history.plan !== "free" && (
              <Link
                className="underline"
                href={`/organizations/${organizationId}/sites/${siteId}/bilan`}
              >
                Bilan mensuel
              </Link>
            )}
          </div>

          {scanRows.length === 0 ? (
            <div className="border-t border-[#242d40] p-6">
              <p className="text-[#7f8a9f]">
                Aucun scan à afficher sur cette période.
              </p>
            </div>
          ) : (
            <>
              <div className="border-t border-[#242d40]">{scanRows[0]}</div>

              {scanRows.length > 1 ? (
                <details className="am-scan-history border-t border-[#242d40]">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-1 py-4 font-semibold text-[#aeb9cc] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#8793ff] sm:px-4">
                    <span>
                      Afficher les scans précédents · {scanRows.length - 1}
                    </span>
                    <span
                      aria-hidden="true"
                      className="am-scan-history-chevron text-[#7685ff]"
                    >
                      ↓
                    </span>
                  </summary>
                  <div className="border-t border-[#242d40]">
                    {scanRows.slice(1)}
                  </div>
                </details>
              ) : null}
            </>
          )}
        </div>
      </section>

      <section
        id="monitoring-planning"
        className="scroll-mt-24 border-t border-[#242d40] pt-9"
      >
        <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.14em] text-[#647188]">
              Configuration récurrente
            </p>
            <h2 className="mt-2 text-2xl font-semibold tracking-[-0.03em]">
              Monitoring
            </h2>
            <p className="mt-2 max-w-2xl text-base leading-6 text-[#6f7b91]">
              Planifiez les scans standards automatiques et les alertes. Les
              audits approfondis restent des actions manuelles distinctes.
            </p>
          </div>
          <span className="w-fit rounded-md border border-[#303a50] px-2.5 py-1 font-mono text-xs uppercase tracking-[0.08em] text-[#9aa6ba]">
            {history.included ? monitoringState.label : "Hors quota"}
          </span>
        </div>
        {history.included ? (
          <ScanSchedulePanel
            organizationId={organizationId}
            siteId={siteId}
            canManage={canManage}
            siteActive={ownershipCurrent}
            allowedFrequencies={
              scheduleState?.allowedFrequencies ?? ["weekly", "monthly"]
            }
            schedule={
              scheduleState?.schedule
                ? {
                    enabled: scheduleState.schedule.enabled,
                    frequency:
                      scheduleState.schedule.frequency === "daily" ||
                      scheduleState.schedule.frequency === "monthly"
                        ? scheduleState.schedule.frequency
                        : "weekly",
                    dayOfWeek: scheduleState.schedule.dayOfWeek,
                    dayOfMonth: scheduleState.schedule.dayOfMonth,
                    minuteOfDay: scheduleState.schedule.minuteOfDay,
                    timeZone: scheduleState.schedule.timeZone,
                    nextRunAt:
                      scheduleState.schedule.nextRunAt?.toISOString() ?? null,
                  }
                : null
            }
          />
        ) : (
          <p className="am-panel p-5">
            Planification suspendue. Si la capacité de votre offre augmente, les
            scans planifiés reprendront automatiquement.
          </p>
        )}
      </section>

      {canManage ? (
        <section className="mt-10 border-t border-[#242d40] pt-9">
          <div className="mb-6">
            <p className="font-mono text-xs uppercase tracking-[0.14em] text-[#647188]">
              Préférences
            </p>
            <h2 className="mt-2 text-2xl font-semibold tracking-[-0.03em]">
              Rapports et alertes
            </h2>
            <p className="mt-3 max-w-3xl text-base leading-6 text-[#6f7b91]">
              Configurez ici la présentation des rapports et les alertes de
              dégradation utilisées depuis votre portail.
            </p>
          </div>

          {history.plan !== "free" ? (
            <ReportBrandingPanel
              organizationId={organizationId}
              brandName={history.access.reportBrandName}
              accentColor={history.access.reportAccentColor}
            />
          ) : (
            <p className="mb-5">
              Les bilans mensuels, la marque et les seuils par site sont inclus
              dans la{" "}
              <Link href="/abonnement" className="underline">
                formule Pro
              </Link>
              .
            </p>
          )}
          <AlertPreferencePanel
            siteId={siteId}
            plan={history.plan}
            organizationId={organizationId}
            enabled={history.access.scanAlertEnabled}
            minimumSeverity={
              history.threshold === "high" || history.threshold === "critical"
                ? history.threshold
                : "medium"
            }
          />
        </section>
      ) : null}
    </WorkspaceShell>
  );
}
