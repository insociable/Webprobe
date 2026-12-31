import type { Metadata } from "next";
import Link from "next/link";
import { ProductMark } from "../components/product-mark";

export const metadata: Metadata = {
  title: "Page introuvable | WebProbe",
  description: "Cette page n’existe pas ou n’est plus disponible.",
  robots: { index: false, follow: false },
};

export default function NotFound() {
  return (
    <div className="wp-wrap max-w-3xl pb-16">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--line)] py-6">
        <Link href="/">
          <ProductMark />
        </Link>
      </header>
      <main id="contenu-principal" className="py-12" tabIndex={-1}>
        <p className="am-kicker">Erreur 404</p>
        <h1 className="mt-4 text-4xl font-semibold tracking-tight">
          Page introuvable
        </h1>
        <p className="mt-4 max-w-2xl leading-7 text-[var(--muted-strong)]">
          Cette adresse ne correspond à aucune page de WebProbe. Elle a
          peut-être été déplacée, ou le lien est incomplet.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/" className="am-button-primary">
            Retour à l’accueil
          </Link>
          <Link href="/sign-in" className="am-button-secondary">
            Connexion
          </Link>
        </div>
      </main>
    </div>
  );
}
