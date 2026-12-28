import { billingConfig, acceptsSubscriptions } from "@/lib/billing-config";
import type { Metadata } from "next";
import Link from "next/link";
import { hostedPlans, plansEnabled, proPriceCents } from "@agency-saas/db";
import { ProductMark } from "@/components/product-mark";
import { ThemeToggle } from "@/components/theme-toggle";
import { BitcoinDonation } from "./bitcoin-donation";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
  robots: { index: true, follow: true },
};
export const dynamic = "force-dynamic";

const features = [
  [
    "Premier audit",
    "Ajoutez votre site après connexion par e-mail. Vérifiez les liens, les redirections, les titres et les en-têtes HTTP observés, sans toucher au DNS.",
  ],
  [
    "Suivi hebdomadaire",
    "Validez votre domaine avec une entrée DNS TXT. Planifiez les contrôles, comparez deux scans et recevez un e-mail en cas de dégradation.",
  ],
  [
    "Audit approfondi",
    "Sur un domaine vérifié, examinez les cookies, les ressources et les performances. Comparez les technologies détectées aux vulnérabilités connues.",
  ],
];
const example = [
  ["03 nov.", "/devis", "200", "Disponible"],
  ["10 nov.", "/devis", "404", "Lien cassé"],
  ["10 nov.", "/demande-de-devis", "200", "Corrigé"],
  ["24 nov.", "/demande-de-devis", "200", "Confirmé"],
];

export default function Home() {
  const hosted = plansEnabled();
  const available = acceptsSubscriptions(billingConfig());
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "WebApplication",
            name: "WebProbe",
            url: "https://webprobe.fr/",
            applicationCategory: "DeveloperApplication",
            description:
              "Audit technique de sites web et suivi des changements.",
          }),
        }}
      />
      <header className="wp-wrap flex flex-wrap items-center justify-between gap-4 border-b border-[var(--line)] py-5">
        <ProductMark />
        <nav
          aria-label="Navigation principale"
          className="flex items-center gap-6 text-sm font-medium"
        >
          <a className="hidden sm:inline" href="#fonctionnement">
            Fonctionnement
          </a>
          <a className="hidden sm:inline" href="#offres">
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
            <p className="am-kicker">Audit web et suivi de sites</p>
            <h1 className="wp-title mt-5">
              Voyez ce qui change. <span>Corrigez ce qui compte.</span>
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-8 text-[var(--muted-strong)]">
              Un site peut rester en ligne avec un lien de devis cassé. WebProbe
              vous aide à repérer les erreurs, à les corriger et à montrer le
              résultat à vos clients.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/sign-in" className="am-button-primary">
                Lancer mon audit gratuit <span aria-hidden="true">→</span>
              </Link>
              <Link href="/exemple" className="am-button-secondary">
                Voir un exemple de rapport
              </Link>
            </div>
            <p className="mt-4 text-sm leading-6 text-[var(--muted-strong)]">
              Un code par e-mail suffit pour commencer. Aucune modification DNS
              pour le premier audit.
            </p>
          </div>
          <article className="am-panel min-w-0 p-5 sm:p-8">
            <p className="am-kicker">Exemple fictif • Novembre</p>
            <h2 className="mt-4 text-2xl font-semibold tracking-tight">
              Le bouton « Devis » fonctionne à nouveau.
            </h2>
            <p className="my-4 text-sm text-[var(--muted-strong)]">
              menuiserie.example
            </p>
            <ol className="divide-y divide-[var(--line)] border-y border-[var(--line)]">
              {example.map(([date, path, code, state]) => (
                <li
                  key={state}
                  className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-1 py-4 sm:grid-cols-[auto_1fr_auto]"
                >
                  <span className="font-mono text-xs text-[var(--muted-strong)]">
                    {date}
                  </span>
                  <div className="min-w-0">
                    <span className="font-semibold">{state}</span>
                    <code className="block break-all text-xs text-[var(--muted-strong)]">
                      {path}
                    </code>
                  </div>
                  <span
                    className={
                      "col-start-2 text-sm font-semibold sm:col-start-auto " +
                      (code === "404" ? "wp-error" : "wp-good")
                    }
                  >
                    HTTP {code}
                  </span>
                </li>
              ))}
            </ol>
            <Link
              href="/exemple"
              className="mt-5 inline-block text-sm font-semibold underline underline-offset-4"
            >
              Lire le bilan complet →
            </Link>
          </article>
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
              WebProbe ne soumet pas de formulaire et ne certifie ni la sécurité
              ni la conformité du site. Pour les services tiers, confirmez les
              indices techniques avant de consulter les informations
              réglementaires de{" "}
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
              L’offre gratuite est ouverte. Les nouvelles souscriptions Pro sont
              momentanément désactivées.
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
                    {pro ? proPriceCents / 100 : 0} €{" "}
                    <span className="text-base font-normal text-[var(--muted-strong)]">
                      {pro ? "HT par mois et par organisation" : "par mois"}
                    </span>
                  </p>
                  <ul className="mb-7 grow space-y-3 leading-6 text-[var(--muted-strong)]">
                    <li>
                      {pro ? "Jusqu’à " : ""}
                      {plan.sites} {pro ? "sites" : "site"} et suivi
                      hebdomadaire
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
                      pro ? (hosted ? "/abonnement" : "/exemple") : "/sign-in"
                    }
                    className={
                      pro ? "am-button-primary" : "am-button-secondary"
                    }
                  >
                    {pro
                      ? hosted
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
        <BitcoinDonation />
      </main>
      <footer className="wp-wrap flex flex-wrap items-center justify-between gap-4 border-t border-[var(--line)] py-8 text-sm text-[var(--muted-strong)]">
        <a href="https://github.com/insociable/Webprobe" className="underline">
          Code source sur GitHub
        </a>
        <a href="/api/health" className="underline">
          État technique du service (JSON)
        </a>
        <div className="md:hidden">
          <ThemeToggle compact />
        </div>
      </footer>
    </>
  );
}
