import type { Metadata } from "next";
import { LegalPage, LegalPlaceholder } from "../../components/legal-page";

export const metadata: Metadata = {
  title: "Conditions générales d’utilisation | WebProbe",
  description: "Conditions d’accès et d’usage du service WebProbe.",
  alternates: { canonical: "/cgu" },
};

export default function CguPage() {
  return (
    <LegalPage kicker="Contrat" title="Conditions générales d’utilisation">
      <section>
        <h2 className="text-xl font-semibold text-[var(--foreground)]">
          Objet
        </h2>
        <p className="mt-3">
          Les présentes conditions régissent l’accès à WebProbe, service d’audit
          et de monitoring technique de sites web édité par{" "}
          <LegalPlaceholder>nom ou raison sociale</LegalPlaceholder>.
        </p>
      </section>
      <section>
        <h2 className="text-xl font-semibold text-[var(--foreground)]">
          Compte
        </h2>
        <p className="mt-3">
          L’accès se fait par code à usage unique envoyé à l’adresse e-mail du
          compte. L’utilisateur est responsable de la sécurité de sa messagerie
          et des actions réalisées depuis son espace.
        </p>
      </section>
      <section>
        <h2 className="text-xl font-semibold text-[var(--foreground)]">
          Usage autorisé
        </h2>
        <p className="mt-3">
          WebProbe observe des ressources HTTP(S) publiques de façon passive et
          bornée. Il n’autorise pas le pentest agressif, le balayage de ports ni
          toute action visant un système sans droit. Le monitoring et l’audit
          approfondi exigent une preuve DNS de maîtrise du domaine.
        </p>
      </section>
      <section>
        <h2 className="text-xl font-semibold text-[var(--foreground)]">
          Offres
        </h2>
        <p className="mt-3">
          L’offre gratuite et l’offre Pro, lorsqu’elle est proposée, sont
          décrites sur la page d’accueil. Les quotas techniques restent
          applicables. Les paiements Pro, s’ils sont ouverts, sont traités par
          Stripe.
        </p>
      </section>
      <section>
        <h2 className="text-xl font-semibold text-[var(--foreground)]">
          Disponibilité et responsabilité
        </h2>
        <p className="mt-3">
          Les rapports décrivent des observations techniques. Ils ne constituent
          ni une certification de sécurité, ni un avis juridique, ni une
          garantie d’absence de vulnérabilité. L’éditeur s’efforce d’assurer la
          disponibilité du service sans obligation de résultat.
        </p>
      </section>
      <section>
        <h2 className="text-xl font-semibold text-[var(--foreground)]">
          Données personnelles
        </h2>
        <p className="mt-3">
          Le traitement des données est décrit dans la{" "}
          <a href="/confidentialite" className="underline">
            politique de confidentialité
          </a>
          .
        </p>
      </section>
      <section>
        <h2 className="text-xl font-semibold text-[var(--foreground)]">
          Droit applicable
        </h2>
        <p className="mt-3">
          Les présentes conditions sont soumises au droit français. En cas de
          litige, et après tentative de résolution amiable, compétence est
          attribuée aux tribunaux de{" "}
          <LegalPlaceholder>ville du ressort compétent</LegalPlaceholder>.
        </p>
      </section>
    </LegalPage>
  );
}
