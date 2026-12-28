import type { Metadata } from "next";
import { OrganizationReadSchema, SiteReadSchema } from "@agency-saas/contracts";
import Link from "next/link";
import { notFound } from "next/navigation";
import { WorkspaceShell } from "@/components/product-shell";
import { PrintReportButton } from "@/components/print-report-button";
import { monthlyReport } from "@/lib/monthly-report";
import { requireCurrentSession } from "@/lib/current-session";
import { CustomizeReport } from "./customize";

export const metadata: Metadata = {
  title: "Bilan mensuel | WebProbe",
  robots: { index: false, follow: false },
};
const labels = {
  verified_monitoring: "Suivi du site vérifié",
  verified_deep_audit: "Audit approfondi",
  public_audit: "Audit public",
};
const day = new Intl.DateTimeFormat("fr-FR", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});

export default async function ReportPage({
  params,
  searchParams,
}: {
  params: Promise<{ organizationId: string; siteId: string }>;
  searchParams: Promise<{ mois?: string }>;
}) {
  const { organizationId, siteId } = await params;
  if (
    !OrganizationReadSchema.shape.id.safeParse(organizationId).success ||
    !SiteReadSchema.shape.id.safeParse(siteId).success
  )
    notFound();
  const { user } = await requireCurrentSession();
  const report = await monthlyReport(
    user.id,
    organizationId,
    siteId,
    (await searchParams).mois,
  );
  if (!report) notFound();
  const href = "/organizations/" + organizationId + "/sites/" + siteId;
  const accent =
    report.accent && /^#[a-f0-9]{6}$/i.test(report.accent)
      ? report.accent
      : undefined;
  return (
    <WorkspaceShell
      trail={[{ label: report.site.name, href }, { label: "Bilan mensuel" }]}
    >
      <div className="report-print-scope max-w-4xl">
        <div className="no-print mb-8 flex flex-wrap items-end justify-between gap-4">
          <form
            action={href + "/bilan"}
            className="flex flex-wrap items-end gap-3"
          >
            <label className="text-sm">
              Mois du bilan
              <select
                className="am-field mt-2"
                name="mois"
                defaultValue={report.period.key}
              >
                {report.months.map((m) => (
                  <option value={m.key} key={m.key}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
            <button className="am-button-secondary">Afficher</button>
          </form>
          <PrintReportButton />
        </div>
        <header
          className="mb-7 border-t-4 border-[var(--accent-strong)] pt-6"
          style={{ borderTopColor: accent }}
        >
          <p className="am-kicker">
            {report.brand || "WebProbe"} · {report.period.label}
          </p>
          <h1 className="my-4 text-3xl font-semibold tracking-tight [overflow-wrap:anywhere] sm:text-4xl">
            Bilan de {report.site.name}
          </h1>
          <p className="text-sm break-all text-[var(--muted-strong)]">
            {new URL(report.site.url).hostname}
          </p>
        </header>
        <CustomizeReport key={report.period.key} />
        <dl className="grid grid-cols-2 gap-4 border-y border-[var(--line)] py-5 sm:grid-cols-4">
          {(
            [
              ["Terminés", report.completed],
              ["En échec", report.failed],
              ["Annulés", report.cancelled],
              ["En cours ou en file", report.inProgress],
            ] as const
          ).map(([label, count]) => (
            <div key={label}>
              <dt className="text-sm text-[var(--muted-strong)]">{label}</dt>
              <dd className="mt-2 text-3xl font-semibold">{count}</dd>
            </div>
          ))}
        </dl>
        {!report.completed && (
          <p className="mt-6">
            Aucun scan terminé pour ce mois. Aucun constat ne peut être établi.
          </p>
        )}
        {report.modes.map((group) => (
          <article key={group.mode} className="mt-7 break-inside-avoid">
            <h2 className="text-xl font-semibold">
              {labels[group.mode]} · {group.count}{" "}
              {group.count === 1 ? "scan terminé" : "scans terminés"}
            </h2>
            <ul className="mt-3 divide-y divide-[var(--line)]">
              {(group.count > 1 ? [group.first, group.last] : [group.last]).map(
                (run) => (
                  <li
                    className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm"
                    key={run.id}
                  >
                    <span>
                      {day.format(run.at)} · {run.pages}{" "}
                      {run.pages === 1 ? "page" : "pages"}
                    </span>
                    <span>
                      {run.total} {run.total === 1 ? "constat" : "constats"},
                      dont {run.major} de niveau élevé ou critique
                    </span>
                    <Link
                      className="no-print underline"
                      href={href + "/scans/" + run.id}
                    >
                      Voir le détail
                    </Link>
                  </li>
                ),
              )}
            </ul>
          </article>
        ))}
        {report.completed > 0 && (
          <section className="mt-7">
            <h2 className="text-xl font-semibold">
              Points à vérifier en priorité
            </h2>
            {report.priorities.length ? (
              <ul className="mt-3 space-y-3">
                {report.priorities.map((point, index) => (
                  <li
                    className="break-inside-avoid [overflow-wrap:anywhere]"
                    key={index}
                  >
                    <strong>
                      {point.level === "critical" ? "Critique" : "Élevé"} ·{" "}
                    </strong>
                    {point.title}{" "}
                    <Link
                      className="no-print text-sm underline"
                      href={href + "/scans/" + point.scanId}
                    >
                      Ouvrir le scan
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2">
                Aucun constat de niveau élevé ou critique sur le dernier scan
                terminé de chaque type.
              </p>
            )}
          </section>
        )}
        <p className="mt-8 border-t border-[var(--line)] pt-4 text-sm leading-6 text-[var(--muted-strong)]">
          Période déterminée par la mise en file, en UTC. Le bilan présente le
          premier et le dernier scan terminé de chaque type, puis jusqu’à cinq
          priorités issues des derniers résultats. Le périmètre observé peut
          varier. Une baisse du nombre de constats ne confirme pas à elle seule
          une correction.
        </p>
      </div>
    </WorkspaceShell>
  );
}
