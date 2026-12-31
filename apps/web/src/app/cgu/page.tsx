import type { Metadata } from "next";
import { requireLegalPagesEnabled } from "../../lib/legal-pages";
import { LegalPage, LegalPlaceholder } from "../../components/legal-page";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Conditions générales d’utilisation | WebProbe",
  description: "Conditions d’accès et d’usage du service WebProbe.",
  alternates: { canonical: "/cgu" },
};

export default function CguPage() {
  requireLegalPagesEnabled();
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
          Offres et prix
        </h2>
        <p className="mt-3">
          L’offre gratuite comprend 1 site et 1 audit approfondi par mois.
          L’offre Pro coûte 30 € TTC par mois et par organisation, pour jusqu’à
          10 sites et 10 audits approfondis par mois. Les quotas techniques
          restent applicables. Les paiements Pro, s’ils sont ouverts, sont
          traités par Stripe. Le régime de TVA applicable est{" "}
          <LegalPlaceholder>régime de TVA</LegalPlaceholder>.
        </p>
      </section>
      <section>
        <h2 className="text-xl font-semibold text-[var(--foreground)]">
          Renouvellement et résiliation
        </h2>
        <p className="mt-3">
          L’abonnement Pro se renouvelle automatiquement chaque mois, sauf
          résiliation. Les modalités de résiliation sont{" "}
          <LegalPlaceholder>modalités de résiliation</LegalPlaceholder>.
        </p>
      </section>
      <section>
        <h2 className="text-xl font-semibold text-[var(--foreground)]">
          Droit de rétractation
        </h2>
        <p className="mt-3">
          Lorsque l’utilisateur est un consommateur, il dispose d’un délai de 14
          jours pour exercer son droit de rétractation, dans les conditions
          prévues par le code de la consommation. Les modalités pratiques
          d’exercice et le formulaire sont{" "}
          <LegalPlaceholder>
            modalités et formulaire de rétractation
          </LegalPlaceholder>
          .
        </p>
      </section>
      <section>
        <h2 className="text-xl font-semibold text-[var(--foreground)]">
          Médiation
        </h2>
        <p className="mt-3">
          Le médiateur de la consommation compétent est{" "}
          <LegalPlaceholder>médiateur de la consommation</LegalPlaceholder>.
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
          litige, une tentative de résolution amiable est recherchée. Pour un
          utilisateur consommateur, les règles protectrices du code de la
          consommation restent applicables, y compris la possibilité de saisir
          les tribunaux du lieu de son domicile. Pour les autres utilisateurs,
          compétence est attribuée aux tribunaux de{" "}
          <LegalPlaceholder>ville du ressort compétent</LegalPlaceholder>.
        </p>
      </section>
    </LegalPage>
  );
}
