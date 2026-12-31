import Link from "next/link";
import type { ReactNode } from "react";
import { legalPagesEnabled } from "../lib/legal-pages";
import { ProductMark } from "./product-mark";

export function LegalPlaceholder({ children }: { children: ReactNode }) {
  return (
    <mark className="rounded bg-[#3a2a12] px-1.5 py-0.5 font-mono text-[0.85em] text-[#ffc47f]">
      [À COMPLÉTER] {children}
    </mark>
  );
}

export function LegalPage({
  kicker,
  title,
  children,
}: {
  kicker: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="wp-wrap max-w-3xl pb-16">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--line)] py-6">
        <Link href="/">
          <ProductMark />
        </Link>
        {legalPagesEnabled() ? (
          <nav
            aria-label="Pages légales"
            className="flex flex-wrap gap-4 text-sm"
          >
            <Link href="/mentions-legales" className="underline">
              Mentions légales
            </Link>
            <Link href="/confidentialite" className="underline">
              Confidentialité
            </Link>
            <Link href="/cgu" className="underline">
              CGU
            </Link>
          </nav>
        ) : null}
      </header>
      <main id="contenu-principal" className="py-12" tabIndex={-1}>
        <p className="am-kicker">{kicker}</p>
        <h1 className="mt-4 text-4xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-4 text-sm leading-6 text-[var(--muted-strong)]">
          Les mentions d’identité encore marquées <strong>[À COMPLÉTER]</strong>{" "}
          doivent être renseignées par l’éditeur avant publication définitive.
          Ce texte décrit le fonctionnement actuel du service ; il ne remplace
          pas un conseil juridique.
        </p>
        <div className="legal-copy mt-10 space-y-8 leading-7 text-[var(--muted-strong)]">
          {children}
        </div>
      </main>
    </div>
  );
}
