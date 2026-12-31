import Link from "next/link";
import { WorkspaceShell } from "@/components/product-shell";
import { requireCurrentSession } from "@/lib/current-session";

const faq = [
  {
    question: "Comment fonctionne la formule gratuite ?",
    answer:
      "Sur le service hébergé avec quotas, chaque organisation dispose d’un site et d’un audit approfondi par mois. La page Mon offre affiche la formule active, le nombre de sites enregistrés et les crédits utilisés. Les sites en attente de vérification occupent une place.",
  },
  {
    question: "À quel moment un audit est-il décompté ?",
    answer:
      "Un audit approfondi est décompté lorsque sa mise en file est enregistrée, y compris si son exécution échoue ensuite. Les scans standards restent soumis à leurs propres limites de fréquence. Le compteur se renouvelle le premier jour du mois à 00 h UTC. Un changement de formule conserve la consommation du mois.",
  },
  {
    question: "Que deviennent mes sites si je quitte Pro ?",
    answer:
      "Une fois les droits Pro expirés, seul le premier site ajouté conserve la possibilité de lancer des scans. Les autres restent consultables, dans les limites de conservation applicables. Les planifications suspendues reprennent lorsque le quota le permet et que la vérification DNS reste valide.",
  },
  {
    question: "Comment préparer le bilan d’un client ?",
    answer:
      "Avec Pro ou l’édition communautaire, ouvrez la fiche du site et choisissez Bilan mensuel. Sélectionnez d’abord le mois, ajoutez si besoin votre logo et une note, puis imprimez en PDF. Le logo et la note restent dans votre navigateur jusqu’au rechargement. Le rapport sépare les différents types de scans afin de comparer des périmètres similaires.",
  },

  {
    question: "Pourquoi n’y a-t-il pas de mot de passe ?",
    answer:
      "Vous recevez un code à usage unique par e-mail pour chaque connexion. Pensez à activer la double authentification sur votre messagerie.",
  },
  {
    question: "Qu’est-ce qu’un audit public ?",
    answer:
      "L’audit public vérifie ponctuellement les ressources accessibles à tout visiteur. Il respecte les limites de consultation et les consignes du fichier robots.txt.",
  },
  {
    question: "Quelle différence entre audit public et monitoring ?",
    answer:
      "L’audit public peut fonctionner avant vérification du domaine. Le monitoring est réservé aux domaines vérifiés et ajoute les scans récurrents, les comparaisons et les alertes associées.",
  },
  {
    question: "Pourquoi vérifier son domaine ?",
    answer:
      "La vérification DNS prouve que vous pouvez administrer le domaine avant d’autoriser le monitoring continu, les audits approfondis et le partage public des rapports. La même vérification suffit pour les deux types de scan.",
  },
  {
    question: "Quelle différence entre un scan et un scan approfondi ?",
    answer:
      "Les deux sont disponibles après la même vérification DNS du domaine. « Lancer un scan » utilise le monitoring standard. « Lancer un scan approfondi » examine notamment les ressources, les cookies et les performances lorsque cette fonctionnalité est activée. Un seul scan peut être actif à la fois pour un site.",
  },
  {
    question: "Comment fonctionne le score ?",
    answer:
      "Le rapport agrège plusieurs domaines techniques. Le score tient compte de la couverture réellement observée et peut être plafonné lorsque certaines analyses sont partielles ou indisponibles.",
  },
  {
    question: "Pourquoi certaines analyses sont-elles partielles ?",
    answer:
      "Une page peut être inaccessible, exclue par la politique de crawl, trop lente ou ne pas fournir un signal exploitable. Le rapport indique la couverture plutôt que d’inventer une mesure manquante.",
  },
  {
    question: "Que signifient les priorités ?",
    answer:
      "Les priorités regroupent les problèmes distincts selon leur niveau d’action, leur sévérité, la couverture et leur récurrence. Elles servent à ordonner le plan de remédiation.",
  },
  {
    question: "Comment exporter un rapport en PDF ?",
    answer:
      "Ouvrez un rapport terminé puis utilisez le bouton d’impression. L’impression locale permet d’enregistrer un PDF, y compris pour un audit public non vérifié.",
  },
  {
    question: "Quand les scans sont-ils relancés ?",
    answer:
      "Un scan peut être lancé manuellement. Sur un domaine vérifié, un responsable peut aussi activer le planning automatique, choisir un rythme quotidien, hebdomadaire ou mensuel, puis son créneau.",
  },
  {
    question: "Comment supprimer un site ?",
    answer:
      "Depuis Mes sites, ouvrez le menu « ⋯ » de la ligne du site puis choisissez « Supprimer le site ». Seuls le propriétaire et les administrateurs peuvent le faire. Après confirmation en retapant le nom du site, ses scans, constats, rapports, liens publics, alertes, réglages et observations CVE sont supprimés définitivement. Un site ne peut pas être supprimé pendant un scan actif.",
  },
  {
    question: "WebProbe scanne-t-il les ports ?",
    answer:
      "Non. WebProbe ne réalise pas de balayage arbitraire TCP ou UDP et ne cartographie pas les ports d’une adresse. Les audits publics et le monitoring restent centrés sur la surface web autorisée par l’URL : HTTP(S), TLS, DNS nécessaire à la vérification et contrôles navigateur/HTTP bornés. L’absence d’un constat WebProbe ne prouve donc pas qu’un port ou un service est absent ; une cartographie réseau doit faire l’objet d’un contrôle séparé et explicitement autorisé.",
  },
  {
    question:
      "Pourquoi un audit public non vérifié ne peut-il pas être partagé ?",
    answer:
      "Tant que le domaine n’est pas vérifié, le rapport reste privé dans votre espace : aucun lien public, jeton de partage ou envoi public n’est autorisé.",
  },
] as const;

export default async function HelpPage() {
  await requireCurrentSession();

  return (
    <WorkspaceShell trail={[{ label: "FAQ / Aide" }]}>
      <section className="border-b border-[#242d40] pb-9">
        <p className="am-kicker">Aide</p>
        <h1 className="mt-4 text-4xl font-semibold tracking-[-0.045em]">
          Comprendre WebProbe
        </h1>
        <p className="mt-4 max-w-3xl leading-7 text-[#8793a8]">
          Les réponses ci-dessous décrivent le fonctionnement actuel du produit,
          notamment la frontière entre audit public et monitoring vérifié.
        </p>
        <Link href="/guide" className="am-button-secondary mt-6">
          Voir le guide utilisateur →
        </Link>
      </section>

      <section className="py-9">
        <div className="space-y-3">
          {faq.map((item) => (
            <details
              key={item.question}
              className="group rounded-lg border border-[#242d40] bg-[#0d111a]"
            >
              <summary className="cursor-pointer list-none px-5 py-4 font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#8793ff]">
                <span className="flex items-center justify-between gap-4">
                  {item.question}
                  <span
                    aria-hidden="true"
                    className="text-[#7685ff] transition group-open:rotate-180"
                  >
                    ↓
                  </span>
                </span>
              </summary>
              <p className="border-t border-[#242d40] px-5 py-4 text-sm leading-6 text-white/55">
                {item.answer}
              </p>
            </details>
          ))}
        </div>
      </section>
    </WorkspaceShell>
  );
}
