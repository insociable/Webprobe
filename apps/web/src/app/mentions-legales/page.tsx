import type { Metadata } from "next";
import { requireLegalPagesEnabled } from "../../lib/legal-pages";
import { LegalPage, LegalPlaceholder } from "../../components/legal-page";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Mentions légales | WebProbe",
  description: "Éditeur, hébergement et contact du service WebProbe.",
  alternates: { canonical: "/mentions-legales" },
};

export default function MentionsLegalesPage() {
  requireLegalPagesEnabled();
  return (
    <LegalPage kicker="Informations légales" title="Mentions légales">
      <section>
        <h2 className="text-xl font-semibold text-[var(--foreground)]">
          Éditeur
        </h2>
        <p className="mt-3">
          Le site https://webprobe.fr est édité par{" "}
          <LegalPlaceholder>nom ou raison sociale</LegalPlaceholder>,{" "}
          <LegalPlaceholder>statut juridique</LegalPlaceholder>, immatriculé
          sous le numéro <LegalPlaceholder>SIRET</LegalPlaceholder>, dont le
          siège est situé{" "}
          <LegalPlaceholder>adresse postale complète</LegalPlaceholder>.
        </p>
        <p className="mt-3">
          Directeur de la publication :{" "}
          <LegalPlaceholder>
            nom du directeur de la publication
          </LegalPlaceholder>
          .
        </p>
        <p className="mt-3">
          Contact :{" "}
          <LegalPlaceholder>adresse e-mail de contact</LegalPlaceholder>.
        </p>
      </section>
      <section>
        <h2 className="text-xl font-semibold text-[var(--foreground)]">
          Hébergement
        </h2>
        <p className="mt-3">
          Hébergeur : <LegalPlaceholder>nom de l’hébergeur</LegalPlaceholder>,{" "}
          <LegalPlaceholder>adresse de l’hébergeur</LegalPlaceholder>,{" "}
          <LegalPlaceholder>
            téléphone ou contact de l’hébergeur
          </LegalPlaceholder>
          .
        </p>
        <p className="mt-3">
          Le trafic public transite également par Cloudflare, qui fournit le
          reverse proxy et la terminaison TLS devant l’application.
        </p>
      </section>
      <section>
        <h2 className="text-xl font-semibold text-[var(--foreground)]">
          Propriété intellectuelle
        </h2>
        <p className="mt-3">
          WebProbe est distribué sous licence GNU Affero General Public License
          v3.0 uniquement. Le code source correspondant au service en ligne est
          proposé depuis le lien « Licence et code source » de la page
          d’accueil.
        </p>
      </section>
    </LegalPage>
  );
}
