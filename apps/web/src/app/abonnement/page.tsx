import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  deepWorkerConfigured,
  hostedPlans,
  organizationBilling,
  planFor,
  proPriceCents,
  usageFor,
} from "@agency-saas/db";
import { eq } from "drizzle-orm";
import { WorkspaceShell } from "@/components/product-shell";
import { getUserMemberships } from "@/lib/membership-context";
import { getCurrentSession } from "@/lib/current-session";
import { billingConfig, acceptsSubscriptions } from "@/lib/billing-config";
import { db } from "@/lib/database";
import { legalPagesEnabled } from "@/lib/legal-pages";
import { billingAction } from "./actions";

export const metadata: Metadata = {
  title: "Mon offre | WebProbe",
  robots: { index: false, follow: false },
};

export default async function Subscription({
  searchParams,
}: {
  searchParams: Promise<{ etat?: string }>;
}) {
  const session = await getCurrentSession();
  if (!session) redirect("/sign-in?offre=pro");
  const memberships = await getUserMemberships(session.user.id);
  if (!memberships.length) redirect("/onboarding?offre=pro");
  const { etat } = await searchParams;
  const config = billingConfig();
  const canSubscribe = acceptsSubscriptions(config);
  const now = new Date();
  const workspaces = await Promise.all(
    memberships.map(async (membership) => {
      const org = membership.organizationId;
      const plan = await planFor(db, org, now);
      if (plan === "community") return { membership, plan } as const;
      if (plan === "owner") return { membership, plan } as const;
      const [usage, [billing]] = await Promise.all([
        usageFor(db, org, now),
        db
          .select({
            until: organizationBilling.proUntil,
            cancelled: organizationBilling.cancelAtPeriodEnd,
            subscription: organizationBilling.subscriptionId,
          })
          .from(organizationBilling)
          .where(eq(organizationBilling.organizationId, org)),
      ]);
      return { membership, plan, usage, billing } as const;
    }),
  );
  return (
    <WorkspaceShell trail={[{ label: "Mon offre" }]}>
      <div className="max-w-4xl space-y-7">
        <header>
          <p className="am-kicker">Abonnement et utilisation</p>
          <h1 className="mt-4 text-4xl font-semibold tracking-tight">
            Mon offre
          </h1>
          <p className="mt-4 leading-7 text-[var(--muted-strong)]">
            Chaque organisation dispose de sa propre formule. Les audits
            approfondis sont décomptés à la mise en file et le compteur repart à
            zéro le 1er du mois à 00 h UTC.
          </p>
        </header>
        {etat === "retour" && (
          <p role="status" className="am-panel p-5">
            Retour de Stripe. L’offre affichée ci-dessous est actualisée après
            confirmation du paiement.{" "}
            <a className="underline" href="/abonnement">
              Actualiser
            </a>
          </p>
        )}
        {etat === "annule" && (
          <p role="status">Vous avez quitté la page de paiement.</p>
        )}
        {etat === "indisponible" && (
          <p role="alert">
            Impossible d’ouvrir l’espace de facturation. Vérifiez vos droits ou
            réessayez plus tard.
          </p>
        )}
        {workspaces.map((row) => {
          const { organizationName, organizationId, role } = row.membership;
          const plan =
            row.plan === "community" || row.plan === "owner"
              ? null
              : hostedPlans[row.plan];
          return (
            <section
              key={organizationId}
              className="am-panel space-y-5 p-5 sm:p-8"
            >
              <h2 className="text-xl font-semibold">
                {organizationName} ·{" "}
                {plan?.label ??
                  (row.plan === "owner"
                    ? "Propriétaire"
                    : "Édition communautaire")}
              </h2>
              {row.plan === "community" || row.plan === "owner" || !plan ? (
                <p>
                  Le service fonctionne sans quotas commerciaux ni facturation.
                  Vous pouvez déjà essayer le bilan mensuel depuis la fiche d’un
                  site.
                </p>
              ) : (
                <>
                  <dl className="grid gap-5 sm:grid-cols-2">
                    {(
                      [
                        ["Sites enregistrés", row.usage.sites, plan.sites],
                        [
                          "Audits approfondis ce mois-ci",
                          row.usage.deep,
                          plan.deep,
                        ],
                      ] as const
                    ).map(([label, count, max]) => (
                      <div
                        key={label}
                        className="border-t border-[var(--line)] pt-4"
                      >
                        <dt className="text-sm text-[var(--muted-strong)]">
                          {label}
                        </dt>
                        <dd className="mt-2 text-3xl font-semibold">
                          {count}{" "}
                          <span className="text-base font-normal">
                            sur {max}
                          </span>
                        </dd>
                      </div>
                    ))}
                  </dl>
                  {!deepWorkerConfigured() && (
                    <p>
                      Les audits approfondis sont actuellement indisponibles. Le
                      compteur ne sera pas débité.
                    </p>
                  )}
                  {row.usage.sites > plan.sites && (
                    <p role="status">
                      Seuls les sites qui entrent dans le quota, par ordre
                      d’ajout, restent suivis. Les autres restent consultables,
                      sans nouveau scan.
                    </p>
                  )}
                  {row.plan === "free" ? (
                    <p className="leading-7">
                      L’offre gratuite inclut 30 jours d’historique. Pro permet
                      de suivre jusqu’à {hostedPlans.pro.sites} sites, de lancer{" "}
                      {hostedPlans.pro.deep} audits approfondis par mois, de
                      retrouver six mois d’historique des sites vérifiés et de
                      personnaliser les alertes et les bilans.
                    </p>
                  ) : (
                    <p>
                      Accès Pro{" "}
                      {row.billing?.cancelled ? "en fin d’abonnement " : ""}
                      jusqu’au{" "}
                      {row.billing?.until?.toLocaleString("fr-FR", {
                        timeZone: "Europe/Paris",
                        dateStyle: "long",
                        timeStyle: "short",
                      })}{" "}
                      (heure de Paris).
                    </p>
                  )}
                  <p className="text-sm leading-6 text-[var(--muted-strong)]">
                    Pro coûte {proPriceCents / 100} € TTC par mois et par
                    organisation pour un maximum de {hostedPlans.pro.sites}{" "}
                    sites.
                    {(canSubscribe || row.billing?.subscription) &&
                      " L’abonnement se renouvelle automatiquement et se gère depuis le portail Stripe."}
                  </p>
                  {role !== "owner" ? (
                    <p>
                      Le propriétaire de l’organisation gère la facturation.
                    </p>
                  ) : !config ||
                    (!row.billing?.subscription && !canSubscribe) ? (
                    <p>Les paiements sont désactivés sur cette instance.</p>
                  ) : (
                    <form action={billingAction}>
                      <input
                        type="hidden"
                        name="organizationId"
                        value={organizationId}
                      />
                      {!config.live && (
                        <p className="mb-3 font-semibold">
                          Mode de test Stripe · Aucun débit réel
                        </p>
                      )}
                      <button className="am-button-primary">
                        {row.billing?.subscription
                          ? "Gérer mon abonnement"
                          : "Passer à Pro sur Stripe"}
                      </button>
                    </form>
                  )}
                </>
              )}
              <Link
                href={"/sites?organization=" + organizationId}
                className="inline-block underline underline-offset-4"
              >
                Voir mes sites
              </Link>
            </section>
          );
        })}
        <Link
          href="/exemple"
          className="inline-block underline underline-offset-4"
        >
          Consulter un exemple de bilan mensuel
        </Link>
        {legalPagesEnabled() ? (
          <p className="text-sm leading-6 text-[var(--muted-strong)]">
            Les conditions de l’offre sont décrites dans les{" "}
            <Link href="/cgu" className="underline">
              CGU
            </Link>{" "}
            et la{" "}
            <Link href="/confidentialite" className="underline">
              politique de confidentialité
            </Link>
            .
          </p>
        ) : null}
      </div>
    </WorkspaceShell>
  );
}
