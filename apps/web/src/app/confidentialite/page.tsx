import type { Metadata } from "next";
import { requireLegalPagesEnabled } from "../../lib/legal-pages";
import { LegalPage, LegalPlaceholder } from "../../components/legal-page";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Politique de confidentialité | WebProbe",
  description:
    "Données traitées par WebProbe, durées de conservation et droits RGPD.",
  alternates: { canonical: "/confidentialite" },
};

export default function ConfidentialitePage() {
  requireLegalPagesEnabled();
  return (
    <LegalPage kicker="Vie privée" title="Politique de confidentialité">
      <section>
        <h2 className="text-xl font-semibold text-[var(--foreground)]">
          Responsable de traitement
        </h2>
        <p className="mt-3">
          Le responsable de traitement est{" "}
          <LegalPlaceholder>nom ou raison sociale</LegalPlaceholder>, joignable
          à <LegalPlaceholder>adresse e-mail de contact</LegalPlaceholder>.
        </p>
      </section>
      <section>
        <h2 className="text-xl font-semibold text-[var(--foreground)]">
          Données collectées
        </h2>
        <ul className="mt-3 list-disc space-y-2 pl-5">
          <li>
            Compte : adresse e-mail, nom affiché, sessions (jeton, adresse IP et
            navigateur lorsque Better Auth les enregistre).
          </li>
          <li>
            Organisation et sites : URL, nom du site, preuve DNS hashée, scans,
            constats, extraits techniques et captures d’écran.
          </li>
          <li>
            Communications : adresses e-mail destinataires des rapports et des
            alertes.
          </li>
          <li>
            Facturation, lorsque l’offre Pro est active : identifiants client et
            d’abonnement Stripe. WebProbe ne stocke pas le numéro de carte.
          </li>
        </ul>
      </section>
      <section>
        <h2 className="text-xl font-semibold text-[var(--foreground)]">
          Finalités et bases légales
        </h2>
        <ul className="mt-3 list-disc space-y-2 pl-5">
          <li>
            Fournir le compte, les audits et le monitoring : exécution du
            contrat.
          </li>
          <li>
            Sécuriser le service, limiter les abus et journaliser les accès
            techniques : intérêt légitime.
          </li>
          <li>
            Facturer l’offre Pro : exécution du contrat et obligations
            comptables.
          </li>
        </ul>
      </section>
      <section>
        <h2 className="text-xl font-semibold text-[var(--foreground)]">
          Sites tiers et audit public
        </h2>
        <p className="mt-3">
          Un audit public peut observer un site accessible sans preuve de
          propriété. Le rapport reste privé tant que le domaine n’est pas
          vérifié. Les pages observées peuvent contenir des données publiées par
          le site cible. L’utilisateur qui lance l’audit doit disposer d’un
          droit ou d’un intérêt légitime pour cette observation.
        </p>
      </section>
      <section>
        <h2 className="text-xl font-semibold text-[var(--foreground)]">
          Destinataires
        </h2>
        <p className="mt-3">
          Les données sont traitées par l’éditeur et ses sous-traitants
          techniques : hébergeur (
          <LegalPlaceholder>nom de l’hébergeur</LegalPlaceholder>), Cloudflare,
          le prestataire d’envoi d’e-mails (
          <LegalPlaceholder>prestataire SMTP</LegalPlaceholder>
          ), Stripe pour les paiements, et StackLégal uniquement pour enrichir
          un service tiers déjà confirmé, sans transmettre l’URL du site
          analysé.
        </p>
      </section>
      <section>
        <h2 className="text-xl font-semibold text-[var(--foreground)]">
          Hébergement et sous-traitants
        </h2>
        <p className="mt-3">
          Les données du service sont hébergées en France. L’identité et
          l’adresse de l’hébergeur restent{" "}
          <LegalPlaceholder>nom et adresse de l’hébergeur</LegalPlaceholder>.
        </p>
        <p className="mt-3">
          Cloudflare assure le reverse proxy et la terminaison TLS. Le
          prestataire d’e-mails et Stripe peuvent traiter certaines données hors
          de l’Union européenne. Les garanties de transfert applicables sont{" "}
          <LegalPlaceholder>
            garanties de transfert hors Union européenne
          </LegalPlaceholder>
          .
        </p>
      </section>
      <section>
        <h2 className="text-xl font-semibold text-[var(--foreground)]">
          Durées de conservation
        </h2>
        <ul className="mt-3 list-disc space-y-2 pl-5">
          <li>Compte : tant que le compte existe.</li>
          <li>
            Audits publics terminés : 90 jours par défaut, sauf partage encore
            actif.
          </li>
          <li>
            Scans de monitoring : conservés tant que le site n’est pas supprimé.
            Les fenêtres d’affichage de 30 jours ou 6 mois ne sont pas des
            délais de suppression.
          </li>
          <li>
            Les sauvegardes sont conservées pour une durée limitée et protégées
            par des accès restreints.
          </li>
        </ul>
      </section>
      <section>
        <h2 className="text-xl font-semibold text-[var(--foreground)]">
          Cookies
        </h2>
        <p className="mt-3">
          WebProbe dépose un cookie de session strictement nécessaire à la
          connexion, ainsi qu’un stockage local du thème d’affichage. Aucun
          cookie publicitaire n’est utilisé par l’application.
        </p>
      </section>
      <section>
        <h2 className="text-xl font-semibold text-[var(--foreground)]">
          Vos droits
        </h2>
        <p className="mt-3">
          Vous pouvez demander l’accès, la rectification, l’effacement, la
          limitation, la portabilité et vous opposer à certains traitements.
          L’export et la suppression du compte sont disponibles depuis l’espace
          connecté lorsque ces fonctions sont activées. Vous pouvez aussi écrire
          à <LegalPlaceholder>adresse e-mail de contact</LegalPlaceholder> et
          introduire une réclamation auprès de la CNIL.
        </p>
      </section>
    </LegalPage>
  );
}
