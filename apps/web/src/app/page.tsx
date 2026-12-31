import { billingConfig, acceptsSubscriptions } from "@/lib/billing-config";
import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { hostedPlans, plansEnabled, proPriceCents } from "@agency-saas/db";
import { ProductMark } from "@/components/product-mark";
import { ThemeToggle } from "@/components/theme-toggle";
import { legalPagesEnabled } from "@/lib/legal-pages";
import { ReportPreview } from "./report-preview";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
  robots: { index: true, follow: true },
};
export const dynamic = "force-dynamic";

const features = [
  [
    "Premier audit",
    "Indiquez l’adresse de votre site. Repérez les liens cassés, les redirections et les titres manquants dans le premier rapport.",
  ],
  [
    "Suivi hebdomadaire",
    "Après vérification du domaine, comparez deux audits et activez les alertes par e-mail pour suivre les dégradations de semaine en semaine.",
  ],
  [
    "Audit approfondi",
    "Sur un domaine vérifié, examinez les cookies, les ressources et les performances. Comparez les technologies détectées aux vulnérabilités connues.",
  ],
];
export default async function Home() {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const hosted = plansEnabled();
  const available = acceptsSubscriptions(billingConfig());
  const showLegalPages = legalPagesEnabled();
  return (
    <>
      <script
        nonce={nonce}
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "WebApplication",
            name: "WebProbe",
            url: "https://webprobe.fr/",
            applicationCategory: "DeveloperApplication",
            description:
              "Audit de sites web, suivi hebdomadaire et rapports de correction pour les indépendants, commerces et agences.",
          }),
        }}
      />
      <header className="wp-wrap flex flex-wrap items-center justify-between gap-4 border-b border-[var(--line)] py-5">
        <ProductMark />
        <nav
          aria-label="Navigation principale"
          className="flex items-center gap-3 text-sm font-medium sm:gap-6"
        >
          <a className="hidden sm:inline" href="#fonctionnement">
            Fonctionnement
          </a>
          <a className="inline" href="#offres">
            Offres
          </a>
          <div className="hidden md:block">
            <ThemeToggle compact />
          </div>
          <Link href="/sign-in" className="am-button-secondary">
            Connexion
          </Link>
        </nav>
      </header>
      <main id="contenu-principal" tabIndex={-1}>
        <section className="wp-wrap grid gap-12 py-14 lg:grid-cols-[1.05fr_1fr] lg:items-center lg:py-24">
          <div className="min-w-0">
            <p className="am-kicker">
              Pour les commerces locaux et les agences
            </p>
            <h1 className="wp-title mt-5">
              Voyez ce qui change. <span>Corrigez ce qui compte.</span>
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-8 text-[var(--muted-strong)]">
              Une photo de produit qui disparaît, un lien de devis cassé, un
              titre manquant… WebProbe repère ces problèmes sur le site d’un
              artisan, d’une boutique, d’un hôtel ou d’un restaurant, et aide
              aussi une agence à suivre les sites de ses clients.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/sign-in" className="am-button-primary">
                Lancer mon audit gratuit <span aria-hidden="true">→</span>
              </Link>
              <a href="#exemples" className="am-button-secondary">
                Voir les exemples
              </a>
            </div>
            <p className="mt-4 text-sm leading-6 text-[var(--muted-strong)]">
              Un code par e-mail suffit pour commencer. Aucune modification DNS
              pour le premier audit.
            </p>
          </div>
          <ReportPreview />
        </section>
        <section className="wp-wrap border-y border-[var(--line)] py-14">
          <h2 className="text-3xl font-semibold tracking-tight">
            À qui s’adresse WebProbe
          </h2>
          <div className="mt-8 grid gap-6 md:grid-cols-2">
            <article className="am-panel p-6">
              <h3 className="text-xl font-semibold">
                Commerce ou activité locale
              </h3>
              <p className="mt-3 leading-7 text-[var(--muted-strong)]">
                Vous voulez savoir si un client peut encore vous appeler, lire
                vos horaires ou envoyer une demande. Le rapport dit ce qui est
                cassé, en langage courant, sans jargon de sécurité.
              </p>
            </article>
            <article className="am-panel p-6">
              <h3 className="text-xl font-semibold">Agence web</h3>
              <p className="mt-3 leading-7 text-[var(--muted-strong)]">
                Vous suivez plusieurs sites. WebProbe compare les audits,
                signale une dégradation et produit un rapport partageable. Le
                suivi régulier demande une preuve que vous maîtrisez le domaine.
              </p>
            </article>
          </div>
        </section>
        <section
          id="fonctionnement"
          className="wp-wrap border-y border-[var(--line)] py-14"
        >
          <h2 className="text-3xl font-semibold tracking-tight">
            Du premier audit au suivi régulier
          </h2>
          <div className="mt-10 grid gap-9 md:grid-cols-3">
            {features.map(([heading, body], i) => (
              <article key={heading}>
                <p className="am-kicker">0{i + 1}</p>
                <h3 className="mt-3 text-xl font-semibold">{heading}</h3>
                <p className="mt-3 leading-7 text-[var(--muted-strong)]">
                  {body}
                </p>
              </article>
            ))}
          </div>
          <details className="mt-8 border-t border-[var(--line)] pt-6">
            <summary className="cursor-pointer font-semibold">
              Quelles sont les limites de l’analyse ?
            </summary>
            <p className="mt-4 max-w-3xl leading-7 text-[var(--muted-strong)]">
              Les constats portent sur les pages et ressources observées.
              WebProbe ne soumet pas de formulaire, ne réalise pas de test
              d’intrusion et ne certifie ni la sécurité ni la conformité du
              site. Pour les services tiers, confirmez les indices techniques
              avant de consulter les informations réglementaires de{" "}
              <a
                href="https://stacklegal.eu"
                className="underline"
                rel="noreferrer"
              >
                StackLégal
              </a>
              .
            </p>
          </details>
        </section>
        <section id="offres" className="wp-wrap py-14">
          <h2 className="text-3xl font-semibold tracking-tight">
            {hosted
              ? "Choisissez votre offre"
              : "WebProbe est gratuit pendant le pilote"}
          </h2>
          {hosted && !available && (
            <p className="mt-3 text-[var(--muted-strong)]">
              Commencez gratuitement avec un site. Les nouvelles souscriptions
              Pro sont momentanément désactivées.
            </p>
          )}
          {!hosted && (
            <p className="mt-3 text-[var(--muted-strong)]">
              Voici les formules prévues pour le service hébergé. Les quotas
              commerciaux et les paiements sont désactivés.
            </p>
          )}
          <div className="mt-8 grid gap-6 md:grid-cols-2">
            {(["free", "pro"] as const).map((key) => {
              const pro = key === "pro",
                plan = hostedPlans[key];
              return (
                <article
                  key={key}
                  className="am-panel flex flex-col p-6 sm:p-8"
                >
                  <h3 className="am-kicker">{plan.label}</h3>
                  <p className="my-3 text-3xl font-semibold">
                    {pro ? proPriceCents / 100 + " € TTC" : "0 €"}{" "}
                    <span className="text-base font-normal text-[var(--muted-strong)]">
                      {pro ? "par mois et par organisation" : "par mois"}
                    </span>
                  </p>
                  <p className="mb-5 text-sm font-medium">
                    {pro
                      ? `Jusqu’à ${plan.sites} sites inclus, soit ${proPriceCents / 100 / plan.sites} € TTC par site et par mois pour ${plan.sites} sites.`
                      : "Pour suivre votre premier site sans carte bancaire."}
                  </p>
                  <ul className="mb-7 grow space-y-3 leading-6 text-[var(--muted-strong)]">
                    <li>
                      {pro
                        ? "Suivi hebdomadaire et alertes e-mail"
                        : "1 site avec suivi hebdomadaire"}
                    </li>
                    <li>
                      {plan.deep}{" "}
                      {pro ? "audits approfondis" : "audit approfondi"} par mois
                    </li>
                    <li>
                      {pro
                        ? "6 mois de suivi des sites vérifiés et seuils d’alerte par site"
                        : "30 jours d’historique et alertes e-mail"}
                    </li>
                    <li>
                      {pro
                        ? "Bilan mensuel avec votre logo, export PDF"
                        : "Rapport WebProbe"}
                    </li>
                  </ul>
                  <Link
                    href={
                      pro
                        ? available
                          ? "/abonnement"
                          : "/exemple?profil=agence"
                        : "/sign-in"
                    }
                    className={
                      pro && !available
                        ? "am-button-secondary"
                        : "am-button-primary"
                    }
                  >
                    {pro
                      ? available
                        ? "Accéder à mon abonnement"
                        : "Découvrir le bilan mensuel"
                      : "Commencer gratuitement"}
                  </Link>
                </article>
              );
            })}
          </div>
          <p className="mt-5 text-sm leading-6 text-[var(--muted-strong)]">
            Le suivi et les audits approfondis exigent une preuve de propriété
            DNS. Les limites techniques de fréquence restent applicables à
            toutes les offres.
          </p>
        </section>
      </main>
      <footer className="wp-wrap flex flex-wrap items-center justify-between gap-4 border-t border-[var(--line)] py-8 text-sm text-[var(--muted-strong)]">
        <span>© WebProbe</span>
        <nav
          aria-label="Liens légaux"
          className="flex flex-wrap items-center gap-4"
        >
          {showLegalPages ? (
            <>
              <a href="/mentions-legales" className="underline">
                Mentions légales
              </a>
              <a href="/confidentialite" className="underline">
                Confidentialité
              </a>
              <a href="/cgu" className="underline">
                CGU
              </a>
            </>
          ) : null}
          <a
            href="https://github.com/insociable/Webprobe"
            className="underline"
          >
            Licence et code source
          </a>
        </nav>
        <details>
          <summary className="cursor-pointer">À propos de WebProbe</summary>
          <div className="mt-3 flex flex-wrap gap-4">
            <a href="/etat-du-service" className="underline">
              État du service
            </a>
            <a href="/robot" className="underline">
              Robot d’exploration
            </a>
          </div>
        </details>
        <div className="md:hidden">
          <ThemeToggle compact />
        </div>
      </footer>
    </>
  );
}
