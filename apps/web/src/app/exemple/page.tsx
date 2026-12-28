import type { Metadata } from "next";
import Link from "next/link";
import { ProductMark } from "@/components/product-mark";
import { PrintReportButton } from "@/components/print-report-button";
export const metadata: Metadata = {
  title: "Exemple de bilan mensuel | WebProbe",
  description:
    "Découvrez comment vérifier la correction d’un lien cassé après une refonte.",
  alternates: { canonical: "/exemple" },
};
const rows = [
  ["3 novembre", "/devis", "200", "La page est accessible."],
  ["10 novembre", "/devis", "404", "Le bouton pointe vers l’ancienne adresse."],
  ["10 novembre", "/demande-de-devis", "200", "L’agence a mis à jour le lien."],
  ["17 novembre", "/demande-de-devis", "200", "La page est accessible."],
  [
    "24 novembre",
    "/demande-de-devis",
    "200",
    "La correction tient dans le temps.",
  ],
];
export default function Example() {
  return (
    <div className="wp-wrap max-w-4xl pb-16">
      <header className="no-print flex flex-wrap items-center justify-between gap-4 border-b border-[var(--line)] py-6">
        <Link href="/">
          <ProductMark />
        </Link>
        <PrintReportButton />
      </header>
      <main
        id="contenu-principal"
        className="report-print-scope py-12"
        tabIndex={-1}
      >
        <p className="am-kicker">Bilan de novembre 2026 • Données fictives</p>
        <h1 className="my-5 max-w-3xl text-4xl leading-tight font-semibold tracking-tight sm:text-5xl">
          Le lien « Devis » fonctionne à nouveau.
        </h1>
        <p className="font-mono text-sm">menuiserie.example</p>
        <p className="mt-5 max-w-2xl leading-7 text-[var(--muted-strong)]">
          Lors de la refonte, la page de devis a changé d’adresse. Le bouton de
          l’accueil pointait encore vers l’ancienne page. L’agence a corrigé le
          lien le 10 novembre.
        </p>
        <h2 className="mt-10 mb-4 text-2xl font-semibold">
          Vérification après la refonte
        </h2>
        <ol className="divide-y divide-[var(--line)] border-y border-[var(--line)]">
          {rows.map(([date, path, code, detail]) => (
            <li
              className="grid gap-2 py-4 md:grid-cols-[130px_180px_100px_1fr]"
              key={date + code}
            >
              <span>{date}</span>
              <code className="break-all text-sm">{path}</code>
              <strong className={code === "200" ? "wp-good" : "wp-error"}>
                HTTP {code}
              </strong>
              <span>{detail}</span>
            </li>
          ))}
        </ol>
        <h2 className="mt-10 mb-3 text-2xl font-semibold">
          Prochaine vérification
        </h2>
        <p className="max-w-2xl leading-7 text-[var(--muted-strong)]">
          Le lien ouvre la bonne page. Pour confirmer la réception des demandes,
          l’agence peut convenir d’un envoi de test avec son client. WebProbe
          n’a envoyé aucun formulaire.
        </p>
        <p className="mt-8 text-sm text-[var(--muted-strong)]">
          Exemple rédigé pour illustrer une intervention. Le bilan automatique
          récapitule les scans et les constats observés.
        </p>
        <Link href="/sign-in" className="am-button-primary no-print mt-6">
          Lancer mon audit gratuit →
        </Link>
      </main>
    </div>
  );
}
