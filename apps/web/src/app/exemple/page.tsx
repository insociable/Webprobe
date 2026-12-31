import type { Metadata } from "next";
import Link from "next/link";
import { ProductMark } from "@/components/product-mark";
import { PrintReportButton } from "@/components/print-report-button";
import { reportExamples, timeline } from "../report-examples";
const exampleTitle = "Exemple de bilan mensuel | WebProbe";
const exampleDescription =
  "Découvrez comment un audit révèle une erreur et comment vérifier la correction.";

export const metadata: Metadata = {
  title: exampleTitle,
  description: exampleDescription,
  alternates: { canonical: "/exemple" },
  openGraph: {
    title: exampleTitle,
    description: exampleDescription,
    url: "https://webprobe.fr/exemple",
    siteName: "WebProbe",
    type: "website",
    locale: "fr_FR",
    images: [
      {
        url: "/og/webprobe-share.png?v=2",
        width: 1200,
        height: 630,
        alt: "WebProbe — audit, monitoring, sécurité, performances et SEO",
        type: "image/png",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: exampleTitle,
    description: exampleDescription,
    images: ["/og/webprobe-share.png?v=2"],
  },
};
export default async function Example({
  searchParams,
}: {
  searchParams: Promise<{ profil?: string | string[] }>;
}) {
  const { profil } = await searchParams;
  const example =
    reportExamples.find((item) => item.id === profil) ?? reportExamples[0];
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
          {example.title}
        </h1>
        <p className="font-mono text-sm">{example.domain}</p>
        <p className="mt-5 max-w-2xl leading-7 text-[var(--muted-strong)]">
          {example.context}
        </p>
        <h2 className="mt-10 mb-4 text-2xl font-semibold">
          Du constat à la correction
        </h2>
        <ol className="divide-y divide-[var(--line)] border-y border-[var(--line)]">
          {timeline(example).map(({ date, value, signal, detail, issue }) => (
            <li
              className="grid gap-2 py-4 md:grid-cols-[130px_180px_100px_1fr]"
              key={date}
            >
              <span>{date}</span>
              <code className="break-all text-sm">{value}</code>
              <strong className={issue ? "wp-error" : "wp-good"}>
                {signal}
              </strong>
              <span>{detail}</span>
            </li>
          ))}
        </ol>
        <h2 className="mt-10 mb-3 text-2xl font-semibold">
          Prochaine vérification
        </h2>
        <p className="max-w-2xl leading-7 text-[var(--muted-strong)]">
          {example.next}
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
