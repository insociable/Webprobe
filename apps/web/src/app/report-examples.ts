export const reportExamples = [
  {
    id: "independant",
    label: "Indépendant",
    domain: "menuiserie.example",
    title: "Le lien de devis fonctionne à nouveau.",
    context:
      "Après la refonte, le bouton « Demander un devis » pointait encore vers l’ancienne adresse. La page d’accueil restait accessible.",
    action: "Le menuisier a mis à jour le lien du bouton.",
    next: "La page s’ouvre. Il reste à faire un envoi de test pour confirmer la réception du devis. WebProbe ne soumet aucun formulaire.",
    before: "/devis",
    after: "/demande-de-devis",
    issue: "Lien cassé",
    signal: "HTTP 404",
    result: "HTTP 200",
  },
  {
    id: "commerce",
    label: "Commerce",
    domain: "atelier-ceramique.example",
    title: "La photo du produit s’affiche à nouveau.",
    context:
      "Une tasse était toujours en vente, mais sa fiche appelait une image supprimée du catalogue. Le serveur renvoyait une erreur pour la photo.",
    action:
      "La boutique a remplacé l’adresse de l’image dans la fiche produit.",
    next: "La nouvelle image est accessible. Vérifiez le cadrage sur mobile et la correspondance avec le produit vendu.",
    before: "/images/tasse.jpg",
    after: "/images/tasse-bleue.webp",
    issue: "Photo absente",
    signal: "HTTP 404",
    result: "HTTP 200",
  },
  {
    id: "agence",
    label: "Agence",
    domain: "studio-client.example",
    title: "La page Services a retrouvé son titre.",
    context:
      "La dernière mise à jour du modèle avait supprimé le titre de la page Services. Le site répondait toujours, mais le nom de la page avait disparu de l’onglet du navigateur.",
    action: "L’agence a rétabli le titre dans le modèle puis relancé un audit.",
    next: "Contrôlez les autres pages qui utilisent ce modèle. Le titre retrouvé ne garantit pas la position du site dans les résultats de recherche.",
    before: "Page /services",
    after: "Nos services | Studio",
    issue: "Titre manquant",
    signal: "Absent",
    result: "Présent",
  },
];

export function timeline(example: (typeof reportExamples)[number]) {
  return [
    {
      date: "03 nov.",
      state: example.issue,
      value: example.before,
      signal: example.signal,
      issue: true,
      detail: "Le premier audit relève l’anomalie.",
    },
    {
      date: "04 nov.",
      state: "Correction vérifiée",
      value: example.after,
      signal: example.result,
      issue: false,
      detail: example.action,
    },
    {
      date: "11 nov.",
      state: "Suivi hebdomadaire",
      value: example.after,
      signal: example.result,
      issue: false,
      detail: "Le contrôle suivant confirme la correction.",
    },
  ];
}
