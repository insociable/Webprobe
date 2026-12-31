import Link from "next/link";
import { WorkspaceShell } from "@/components/product-shell";
import { getWorkspaceOverview } from "@/lib/workspace-overview";
import { listPendingInvitationsForEmail } from "@/lib/organization-invitations";
import { organizationRoleLabel } from "@/lib/organization-permissions";
import { PendingInvitations } from "../onboarding/pending-invitations";

export default async function DashboardPage() {
  const {
    user,
    sites,
    createSiteHref,
    scansInProgress,
    majorFindings,
    downSites,
    vulnerabilitySummary,
  } = await getWorkspaceOverview();
  const emailFallbackName = user.email.split("@")[0] ?? "";
  const displayName =
    user.name.trim() && user.name !== "Utilisateur"
      ? user.name
      : emailFallbackName || "vous";
  const pendingInvitations = await listPendingInvitationsForEmail(user.email);

  return (
    <WorkspaceShell trail={[{ label: "Tableau de bord" }]}>
      <PendingInvitations
        description="Vous pouvez rejoindre une autre organisation avec l’adresse de ce compte."
        invitations={pendingInvitations.map((invitation) => ({
          id: invitation.id,
          organizationName: invitation.organizationName,
          roleLabel: organizationRoleLabel(invitation.role),
        }))}
      />
      <section className="grid gap-8 border-b border-[#242d40] pb-9 lg:grid-cols-[1fr_auto] lg:items-end">
        <div>
          <p className="am-kicker">Vue générale</p>
          <h1 className="mt-4 text-4xl font-semibold tracking-[-0.045em] sm:text-5xl">
            Bonjour {displayName}
          </h1>
          <p className="mt-4 max-w-2xl leading-7 text-[#8793a8]">
            L’état de vos sites et les points à corriger, en un regard.
          </p>
        </div>
        {createSiteHref ? (
          <Link href={createSiteHref} className="am-button-primary">
            {sites.length === 0
              ? "Ajouter mon premier site"
              : "Ajouter un site"}
            <span aria-hidden="true">+</span>
          </Link>
        ) : null}
      </section>

      <section
        className="border-b border-[#242d40] py-7"
        aria-label="Synthèse du compte"
      >
        <div className="am-metric-grid">
          <div className="am-metric-cell">
            <p className="am-metric-label">Sites</p>
            <p className="am-metric-value">{sites.length}</p>
          </div>
          <div className="am-metric-cell">
            <p className="am-metric-label">Scans en cours</p>
            <p className="am-metric-value">{scansInProgress}</p>
          </div>
          <div className="am-metric-cell">
            <p className="am-metric-label">À corriger en priorité</p>
            <p className="am-metric-value">{majorFindings}</p>
          </div>
          <div className="am-metric-cell">
            <p className="am-metric-label">Sites indisponibles</p>
            <p className="am-metric-value">{downSites}</p>
          </div>
        </div>
      </section>

      <section
        className="border-b border-[#242d40] py-7"
        aria-labelledby="vulnerability-summary-title"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="am-kicker">Logiciels du site</p>
            <h2
              id="vulnerability-summary-title"
              className="mt-2 text-2xl font-semibold tracking-[-0.03em]"
            >
              Failles déjà publiées
            </h2>
          </div>
          <Link href="/sites" className="text-sm font-semibold text-[#8793ff]">
            Voir les sites →
          </Link>
        </div>

        {vulnerabilitySummary.technologies === 0 ? (
          <div className="mt-5 border-l-2 border-[#46557a] bg-[#0d121d] p-5">
            <p className="text-sm leading-6 text-[#8d98ad]">
              Aucun inventaire technologique exploitable n’est encore
              disponible. Les prochains scans peuvent alimenter cette synthèse à
              partir de signaux passifs réellement observés.
            </p>
          </div>
        ) : (
          <>
            <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[
                ["Technologies observées", vulnerabilitySummary.technologies],
                ["CVE confirmées", vulnerabilitySummary.confirmed],
                ["Versions à renseigner", vulnerabilitySummary.versionChecks],
                ["CVE potentielles", vulnerabilitySummary.potential],
                ["CISA KEV", vulnerabilitySummary.kev],
                ["Vérifiées et masquées", vulnerabilitySummary.reviewed],
                [
                  "Écartées par version déclarée",
                  vulnerabilitySummary.excluded,
                ],
              ].map(([label, value]) => (
                <div key={String(label)} className="am-panel-soft p-4">
                  <p className="text-xs uppercase tracking-[0.12em] text-white/35">
                    {String(label)}
                  </p>
                  <p className="mt-2 text-2xl font-semibold">{Number(value)}</p>
                </div>
              ))}
            </div>
            {vulnerabilitySummary.confirmed === 0 &&
            vulnerabilitySummary.potential === 0 ? (
              <p className="mt-4 text-sm leading-6 text-[#7f8a9f]">
                {vulnerabilitySummary.reviewed > 0
                  ? "Aucune CVE restant à suivre. Les correspondances vérifiées restent consultables sur la fiche du site."
                  : "Aucune CVE actuellement corrélée aux technologies et versions observées. Cela ne garantit pas l’absence de vulnérabilité."}
              </p>
            ) : (
              <p className="mt-4 text-sm leading-6 text-[#7f8a9f]">
                Renseignez une version par technologie sur la fiche du site :
                WebProbe compare ensuite tout le lot au catalogue NVD. Les CVE
                potentielles partagent souvent une même version manquante ;
                elles ne demandent pas chacune une vérification séparée.
              </p>
            )}
          </>
        )}
      </section>

      <section className="grid gap-8 py-9 lg:grid-cols-[minmax(0,1fr)_minmax(300px,0.85fr)] lg:items-center">
        <div>
          <p className="am-kicker">WebProbe</p>
          <h2 className="mt-3 text-3xl font-semibold tracking-[-0.035em]">
            Comprendre votre site. Suivre son évolution.
          </h2>
          <p className="mt-4 max-w-2xl leading-7 text-[#8793a8]">
            Lancez un audit d’un site public pour repérer les pages cassées, les
            lenteurs et les informations manquantes. Le rapport dit quoi
            corriger, en commençant par ce qui gêne un client.
          </p>
          <p className="mt-4 max-w-2xl leading-7 text-[#8793a8]">
            Après vérification du domaine par DNS, activez le monitoring
            récurrent, comparez les scans dans le temps et recevez des alertes.
          </p>
          <div
            className="mt-6 grid gap-3 sm:grid-cols-2"
            aria-label="Types de scan"
          >
            <div className="am-panel-soft p-4">
              <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8793ff]">
                Scan standard
              </p>
              <p className="mt-2 text-sm font-semibold text-[#e5e9f2]">
                Contrôle rapide du site
              </p>
              <p className="mt-1 text-xs leading-5 text-[#7f8a9f]">
                Pour le suivi courant, les changements et les alertes.
              </p>
            </div>
            <div className="am-panel-soft p-4">
              <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#39c7ff]">
                Audit approfondi
              </p>
              <p className="mt-2 text-sm font-semibold text-[#e5e9f2]">
                Analyse plus complète d’un domaine vérifié
              </p>
              <p className="mt-1 text-xs leading-5 text-[#7f8a9f]">
                Navigation bornée et contrôles techniques plus poussés.
              </p>
            </div>
          </div>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link href="/sites" className="am-button-secondary">
              Voir mes sites →
            </Link>
            <Link href="/guide" className="am-button-secondary">
              Consulter le guide
            </Link>
          </div>
        </div>

        <div
          className="am-panel p-5 sm:p-6"
          aria-label="Aperçu illustratif d’un rapport"
        >
          <div className="flex items-center justify-between gap-3 border-b border-[#242d40] pb-4">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#8793a8]">
                Aperçu illustratif
              </p>
              <p className="mt-2 font-semibold">Rapport de site</p>
            </div>
            <span className="rounded-md border border-[#303a50] px-2 py-1 font-mono text-[10px] uppercase tracking-[0.08em] text-[#9aa6ba]">
              Audit
            </span>
          </div>
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            {[
              { label: "Sécurité", tone: "bg-[#6d7cff]", width: "w-3/4" },
              { label: "Performance", tone: "bg-[#39c7ff]", width: "w-2/3" },
              { label: "SEO", tone: "bg-[#51d3a5]", width: "w-4/5" },
              { label: "Accessibilité", tone: "bg-[#ffb45f]", width: "w-3/5" },
            ].map((category) => (
              <div key={category.label} className="am-panel-soft p-4">
                <p className="text-xs text-[#aab5c9]">{category.label}</p>
                <div className="mt-4 h-1.5 rounded-full bg-[#242d40]">
                  <div
                    className={`h-full rounded-full ${category.tone} ${category.width}`}
                  />
                </div>
              </div>
            ))}
          </div>
          <div className="am-panel-soft mt-3 flex items-center gap-3 p-4">
            <span className="size-2 shrink-0 rounded-full bg-[#6d7cff]" />
            <p className="text-xs text-[#aab5c9]">
              Constats → actions → suivi des prochains scans
            </p>
          </div>
        </div>
      </section>
    </WorkspaceShell>
  );
}
