import type { Metadata } from "next";
import Link from "next/link";
import { ProductMark } from "../../components/product-mark";
import {
  collectPublicReadiness,
  type PublicReadiness,
} from "../../lib/health-readiness";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "État du service | WebProbe",
  description:
    "Résumé public de disponibilité de WebProbe : service opérationnel ou dégradé.",
  robots: { index: false, follow: false },
};

const checkLabels: Record<keyof PublicReadiness["checks"], string> = {
  database: "Base de données",
  valkey: "File et cache",
  worker: "Traitement des scans",
  queue: "File d’attente",
  browser: "Navigateur d’analyse",
};

function formatCheckedAt(value: string): string {
  return new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Europe/Paris",
  }).format(new Date(value));
}

export default async function ServiceStatusPage() {
  const readiness = await collectPublicReadiness();
  const operational = readiness.status === "ready";

  return (
    <div className="wp-wrap max-w-3xl pb-16">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--line)] py-6">
        <Link href="/">
          <ProductMark />
        </Link>
        <Link href="/" className="text-sm underline">
          Retour au site
        </Link>
      </header>
      <main id="contenu-principal" className="py-12" tabIndex={-1}>
        <p className="am-kicker">Disponibilité</p>
        <h1 className="mt-4 text-4xl font-semibold tracking-tight">
          État du service
        </h1>
        <p className="mt-4 max-w-2xl leading-7 text-[var(--muted-strong)]">
          Ce résumé indique si WebProbe peut traiter les audits. Il ne détaille
          ni les comptes, ni les sites, ni les scans.
        </p>
        <section className="am-panel mt-8 p-6" aria-live="polite">
          <p className="text-sm text-[var(--muted-strong)]">État actuel</p>
          <p className="mt-2 text-3xl font-semibold tracking-tight">
            {operational ? "OK" : "Dégradé"}
          </p>
          <p className="mt-3 leading-7 text-[var(--muted-strong)]">
            {operational
              ? "Les composants nécessaires au service répondent."
              : "Au moins un composant nécessaire au service est indisponible. Les audits peuvent être retardés."}
          </p>
          <p className="mt-3 text-sm text-[var(--muted-strong)]">
            Vérifié le {formatCheckedAt(readiness.checkedAt)}
          </p>
        </section>
        <section className="mt-8">
          <h2 className="text-xl font-semibold">Composants</h2>
          <ul className="mt-4 divide-y divide-[var(--line)] border-y border-[var(--line)]">
            {(
              Object.entries(readiness.checks) as Array<
                [keyof PublicReadiness["checks"], "up" | "down"]
              >
            ).map(([key, status]) => (
              <li
                key={key}
                className="flex items-center justify-between gap-4 py-3 text-sm"
              >
                <span>{checkLabels[key]}</span>
                <span>{status === "up" ? "Disponible" : "Indisponible"}</span>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  );
}
