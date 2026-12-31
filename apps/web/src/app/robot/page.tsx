import type { Metadata } from "next";
import Link from "next/link";
import { ProductMark } from "../../components/product-mark";
import { legalPagesEnabled } from "../../lib/legal-pages";

export const metadata: Metadata = {
  title: "Robot d’exploration | WebProbe",
  description:
    "Identité du crawler WebProbe, consignes pour le bloquer et canal de contact.",
  alternates: { canonical: "/robot" },
};

export default function RobotPage() {
  const showLegalPages = legalPagesEnabled();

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
        <p className="am-kicker">Exploration</p>
        <h1 className="mt-4 text-4xl font-semibold tracking-tight">
          Robot d’exploration WebProbe
        </h1>
        <p className="mt-4 max-w-2xl leading-7 text-[var(--muted-strong)]">
          WebProbe analyse des sites web publics à la demande d’un utilisateur.
          Cette page décrit l’identité du robot, son comportement et la façon de
          limiter ou d’interdire ses visites.
        </p>

        <section className="mt-10">
          <h2 className="text-xl font-semibold">Identité</h2>
          <p className="mt-3 leading-7 text-[var(--muted-strong)]">
            Le robot s’identifie ainsi dans l’en-tête User-Agent :
          </p>
          <p className="mt-3 font-mono text-sm">
            WebProbe/0.1.0 (+https://webprobe.fr/robot)
          </p>
          <p className="mt-3 leading-7 text-[var(--muted-strong)]">
            Le jeton utilisé pour lire robots.txt est <code>WebProbe</code>.
          </p>
        </section>

        <section className="mt-10">
          <h2 className="text-xl font-semibold">Comportement</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 leading-7 text-[var(--muted-strong)]">
            <li>
              Requêtes HTTP GET uniquement, sans soumission de formulaire.
            </li>
            <li>
              Respect de robots.txt pour le jeton WebProbe et pour le groupe
              générique *.
            </li>
            <li>
              Délai entre les requêtes vers un même hôte, concurrence bornée, et
              nouvelles tentatives limitées en cas de réponse 429 ou 503.
            </li>
            <li>
              Découverte des pages par les liens internes et, lorsqu’ils sont
              publiés, par sitemap.xml.
            </li>
            <li>
              Aucune tentative d’accès aux adresses privées, locales ou de
              métadonnées cloud.
            </li>
          </ul>
        </section>

        <section className="mt-10">
          <h2 className="text-xl font-semibold">
            Bloquer ou ralentir le robot
          </h2>
          <p className="mt-3 leading-7 text-[var(--muted-strong)]">
            Pour interdire l’exploration, ajoutez par exemple dans robots.txt :
          </p>
          <pre className="mt-3 overflow-x-auto rounded-md border border-[var(--line)] p-4 text-sm">
            {`User-agent: WebProbe
Disallow: /`}
          </pre>
          <p className="mt-3 leading-7 text-[var(--muted-strong)]">
            Pour imposer une pause entre deux visites, utilisez{" "}
            <code>Crawl-delay</code>. WebProbe plafonne cette valeur à 10
            secondes. Un refus explicite dans robots.txt est respecté avant
            toute navigation.
          </p>
        </section>

        <section className="mt-10">
          <h2 className="text-xl font-semibold">Contact</h2>
          <p className="mt-3 leading-7 text-[var(--muted-strong)]">
            Pour une question sur le robot, un blocage ou un signalement,
            écrivez via le canal privé décrit dans la{" "}
            <a
              href="https://github.com/insociable/Webprobe/blob/main/SECURITY.md"
              className="underline"
            >
              politique de sécurité
            </a>
            {showLegalPages ? (
              <>
                , ou consultez les{" "}
                <Link href="/mentions-legales" className="underline">
                  mentions légales
                </Link>
              </>
            ) : null}
            . Le code source du service est disponible sur{" "}
            <a
              href="https://github.com/insociable/Webprobe"
              className="underline"
            >
              GitHub
            </a>
            .
          </p>
        </section>
      </main>
    </div>
  );
}
