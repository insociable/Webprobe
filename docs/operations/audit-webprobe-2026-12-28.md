# WebProbe · Revue technique et fonctionnelle du 28 décembre 2026

**Décision proposée** — Tester cette version sur une préproduction isolée, avec la facturation désactivée. Conserver le moteur d’audit actuel et le déploiement en deux services. Ouvrir les offres après inventaire des organisations existantes et recette du paiement.

| Repère                       | Résultat                                                                                                                                                                                                  |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Référence initiale           | [main au début de la revue](https://github.com/insociable/Webprobe/commit/9131b0b7b63f6d8cc56d07479c3771b9fe61c2a1) · 472 fichiers suivis dont 343 fichiers TypeScript et TSX                             |
| Version applicative vérifiée | [2669e3e](https://github.com/insociable/Webprobe/commit/2669e3e0b617720d5a552e92661ddc38105be8da) · [contrôles GitHub](https://github.com/insociable/Webprobe/actions/runs/52253971356)                   |
| Livrable                     | [Branche de travail](https://github.com/insociable/Webprobe/tree/codex/webprobe-audit-offres) · [différence avec main](https://github.com/insociable/Webprobe/compare/main...codex/webprobe-audit-offres) |
| Mise en service              | Aucune modification de la VM, de la branche principale ou des données de production. Aucun paiement, aucune campagne diffusée.                                                                            |

## 1. Périmètre et méthode

La revue couvre le dépôt à la référence indiquée. Elle combine inventaire des modules, lecture ciblée des chemins critiques, contrôles automatisés du monorepo, exécution locale des migrations et parcours navigateur avec données fictives. Elle ne constitue ni une vérification manuelle de chaque ligne, ni un test d’intrusion, ni une certification de sécurité ou d’accessibilité. Les branches de développement non fusionnées restent hors de cette version.

- **Application Web** — accueil, indexation, connexion par code, création de profil, espaces de travail, rôles, ajout et import de sites, historique, planification, alertes, rapports, partage, bilans et facturation.
- **Traitements en arrière-plan** — planification, mise en file, reprise après échec, conservation des audits publics, notifications, persistance, statut des services et compatibilité des contrôles existants. Les tests navigateur du moteur utilisent des ressources simulées.
- **Socle partagé** — contrats, règles d’accès, migrations Drizzle, PostgreSQL, Valkey, limites d’usage, dépendances, scripts de tests, contrôle de types, compilation et automatisation GitHub.
- **Exploitation** — lecture du guide et des paramètres versionnés. La version effectivement servie, le proxy, le stockage, la délivrabilité et la restauration restent à constater sur la VM.

## 2. Constats et corrections

| Priorité | Constat et conséquence                                                                                                                                                                  | Correction ou contrôle restant                                                                                                                                                                                                                                          |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Haute    | Une dérogation temporaire expirée bloquait le contrôle de dépendances. L’ancien enchaînement pouvait empêcher le passage d’OSV.                                                         | Dérogation supprimée après [retrait de l’avis](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm). Contrôles de production et OSV indépendants. Aucun avis ignoré dans la configuration.                                                                                |
| Haute    | Le premier `pnpm audit` signalait 38 alertes, dont 5 critiques, 9 élevées, 21 modérées et 3 faibles.                                                                                    | Mises à jour de Next.js, Better Auth, React, Nodemailer, des outils de test et du graphe verrouillé. Les deux audits finaux affichent zéro alerte connue à la date du contrôle. Ces chiffres portent sur les dépendances, sans conclusion sur l’exploitabilité du site. |
| Haute    | Les tests vidaient la base Valkey 15 au démarrage et à la fermeture, y compris sur certains chemins d’erreur.                                                                           | Suppression de ces vidages. Le lanceur refuse une base déjà occupée. Des files de test uniques sont nettoyées individuellement. Une clé témoin a survécu au refus et un passage complet sur base vide a laissé zéro clé.                                                |
| Haute    | Un ajout unitaire et un import simultanés pouvaient dépasser une limite si elle était contrôlée uniquement dans l’interface.                                                            | Réservation des places sous verrou transactionnel et import intégral ou refusé. Décompte mensuel atomique dans la transaction qui crée le scan et son intention de mise en file.                                                                                        |
| Haute    | Il fallait distinguer un véritable droit Pro d’un simple retour du navigateur après paiement.                                                                                           | Accès à la facturation réservé au propriétaire. Vérification du prix côté serveur, signature sur le corps brut, mode test ou réel, consultation de l’état Stripe sous verrou et échéance en base. Les paramètres de retour ne modifient aucun droit.                    |
| Haute    | L’interface pouvait demander un audit approfondi sans vérifier la configuration du moteur.                                                                                              | En mode hébergé, si la configuration locale du Web le déclare indisponible, la commande est refusée avant décompte. Même règle de configuration pour les deux services. La santé réelle du worker reste à vérifier au déploiement.                                      |
| Moyenne  | La vérification TypeScript racine omettait l’application Web. Après compilation, certains tests étaient exécutés deux fois.                                                             | Génération des types de routes Next et vérification TypeScript du Web. Exclusion des copies compilées, suppression du cache de résultats de tests et prise en compte du mode navigateur.                                                                                |
| Moyenne  | Le tableau de bord affichait un statut positif constant. La page du parc chargeait des synthèses inutilisées et pouvait proposer l’ajout dans une autre organisation que celle filtrée. | Lien vers l’état réel du service. Requêtes de synthèse évitées sur le parc. Cible d’ajout et d’import alignée sur l’organisation filtrée. Pagination bornée et organisation vide sélectionnable.                                                                        |
| Moyenne  | L’historique récupérait des résumés complets pour afficher un simple nombre. Les comparaisons devaient respecter la période de l’offre.                                                 | Projection du nombre de constats. Fenêtre de comparaison appliquée aux fiches, au parc et au rapport partagé. Les rapports existants restent consultables selon leurs autorisations et leur conservation.                                                               |
| Moyenne  | Le parcours public n’expliquait pas concrètement ce que le client recevrait. Un incident réseau pouvait laisser la connexion dans l’attente.                                            | Accueil réécrit autour d’un lien de devis cassé, exemple fictif, offres et retour au bon écran après connexion. Gestion des erreurs réseau. FAQ et guide mis à jour.                                                                                                    |
| Moyenne  | Le bilan d’agence manquait. L’impression du premier essai reprenait la navigation.                                                                                                      | Bilan privé mensuel, logo local, note, export par impression du navigateur, navigation masquée. Le rapport sépare les types de scans et ne déduit pas une correction d’une simple baisse des constats.                                                                  |
| Moyenne  | Les en-têtes HTTP de protection étaient partiels au niveau applicatif.                                                                                                                  | Restrictions de cadrage, d’objets et de base d’URL, protection de type MIME et politique de référent renforcée sur les partages. La politique de contenu ne filtre pas tous les scripts. Vérifier sa combinaison avec le proxy.                                         |

## 3. Ce que voit le client

Les limites suivantes s’appliquent **par organisation**, uniquement lorsque le mode hébergé est activé. Le tarif est un choix de lancement à valider avant ouverture.

| Fonction                                    | Gratuit                         | Pro                                        |
| ------------------------------------------- | ------------------------------- | ------------------------------------------ |
| Tarif mensuel                               | 0 €                             | 30 € TTC                                   |
| Sites, y compris en attente de vérification | 1                               | 10                                         |
| Audits approfondis par mois civil UTC       | 1                               | 10                                         |
| Suivi hebdomadaire sur domaine vérifié      | Inclus                          | Inclus                                     |
| Historique visible sur la fiche             | 30 jours, 100 résultats maximum | 6 mois, 200 résultats maximum              |
| Alertes de dégradation                      | Dès le niveau moyen             | Seuil réglable par site et par responsable |
| Bilan client personnalisé                   | Rapport standard                | Bilan mensuel, couleur, nom, logo et note  |

**Comptage.** Un crédit est utilisé à la validation de la mise en file. Un échec avant validation annule le décompte. Un échec ultérieur du traitement ne recrédite pas automatiquement l’organisation. Le compteur est conservé après suppression d’un site ou changement de formule. Il repart à zéro le premier jour du mois à 00 h UTC. Les limites techniques et la vérification DNS restent indépendantes de la formule.

**Fin d’abonnement.** Seuls les sites les plus anciens dans la limite de l’offre restent suivis. En cas d’égalité sur la date d’ajout, l’identifiant départage les sites. Les autres restent visibles. Leurs échéances avancent sans créer de nouveaux scans et la planification peut reprendre quand une place redevient disponible. Les travaux déjà en file ne sont pas annulés. L’utilisateur peut toujours gérer ses données. Le bouton d’activation des alertes concerne toute son organisation, le seuil Pro est propre au site.

**Conservation.** Les fenêtres d’affichage ne sont pas des délais de suppression. Les audits publics ont une purge distincte de 90 jours par défaut, sous réserve des exceptions prévues pour les partages actifs. Les six mois annoncés concernent le suivi vérifié. Un rapport déjà connu peut rester accessible par son lien si ses conditions d’accès sont satisfaites. Ne pas promettre six mois de captures d’écran.

**Bilan.** Le mois en cours et les cinq précédents sont sélectionnables. Les dates correspondent à la mise en file en UTC. Chaque catégorie affiche les premier et dernier résultats terminés. Jusqu’à cinq priorités sont extraites des derniers scans. Le logo PNG ou JPEG de 1 Mo maximum et la note restent en mémoire dans l’onglet. Ils sont perdus au rechargement. L’export PDF utilise la boîte d’impression locale. L’exemple public est une intervention fictive rédigée. Le bilan automatique est factuel et ne teste pas l’envoi de formulaires.

## 4. Vérifications réalisées

Environnement isolé avec Node 24, pnpm 10.17.1, PostgreSQL 17, Valkey 8 et Chromium 158 local. Le navigateur a été fourni séparément du téléchargement standard Playwright. Répéter la recette avec le binaire prévu sur la VM.

| Vérification                                                            | Résultat                                                                                                                                                                                                                               |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Installation avec verrou, cohérence Drizzle, migration sur base de test | Réussies                                                                                                                                                                                                                               |
| Typage du monorepo, lint Web, compilation Next et worker                | Réussis                                                                                                                                                                                                                                |
| Contrats, sécurité, base de données                                     | 26 + 31 + 2 tests réussis                                                                                                                                                                                                              |
| Application Web                                                         | 189 tests réussis                                                                                                                                                                                                                      |
| Worker, dont 3 tests avec Chromium                                      | 341 tests réussis                                                                                                                                                                                                                      |
| **Total**                                                               | **589 réussites sur 115 fichiers, aucun test ignoré**                                                                                                                                                                                  |
| Parcours publics                                                        | Accueil, exemple et connexion, en clair et sombre, sur 320, 375, 768 et 1 280 px. Navigation clavier, absence de débordement horizontal et vérifications axe sur les largeurs extrêmes.                                                |
| Parcours privés                                                         | Code reçu sur SMTP local, première connexion, profil, retour à Mon offre, ajout d’un site, mise en file, deuxième site bloqué, bilan inaccessible en gratuit, accès Pro simulé, changement de mois et impression A4 avec logo et note. |
| Accessibilité ciblée                                                    | Aucun écart axe détecté sur les échantillons examinés du tableau de bord, du parc, de la fiche site, du guide, de l’aide, de l’offre et du bilan. Lecture d’écran et usage sur téléphone réel à compléter.                             |
| Facturation                                                             | SDK Stripe et notifications de test signées localement. Réponses du fournisseur simulées pour les doubles demandes, droits, facture impayée, prix incorrect, doublon d’abonnement et résiliation. Aucun appel de facturation réel.     |

Le formatage du dépôt a été vérifié avec Prettier. Les migrations ont été rejouées sur une base déjà à jour. La requête d’impact ci-dessous a retourné les deux organisations concernées et les trois sites suspendus attendus sur un jeu de données fictif. Ces chiffres ne décrivent pas la production.

Les tests d’intégration se lancent sur des services dédiés, avec une base Valkey 15 vide. La commande de tests crée une base PostgreSQL temporaire et la supprime en fin de parcours. Les variables de connexion et le navigateur doivent déjà être configurés pour cet environnement.

```bash
pnpm install --frozen-lockfile
pnpm --filter @agency-saas/db exec drizzle-kit check
pnpm --filter @agency-saas/db db:migrate
pnpm format:check
pnpm lint
pnpm typecheck
RUN_DB_INTEGRATION=1 RUN_REDIS_INTEGRATION=1 RUN_BROWSER_INTEGRATION=1 pnpm test
pnpm build
pnpm audit
pnpm audit --prod
node scripts/security/check-braces-exception.mjs
```

Démarrer ensuite le Web local, puis exécuter `A11Y_BASE_URL=http://127.0.0.1:3000 pnpm --filter web test:a11y:smoke`. La variable facultative `A11Y_CHROMIUM_PATH` choisit l’exécutable pour ce test d’interface.

## 5. Recette sur VM et retour arrière

1. **Identifier la version servie.** Relever les répertoires de travail et les révisions effectives des deux services avec le [guide d’exploitation](production.md). Un dépôt de configuration peut être distinct du code exécuté. Comparer les changements locaux et les migrations déjà appliquées.
2. **Sauvegarder et vérifier une restauration.** Conserver la version précédente, PostgreSQL, la configuration protégée et les artefacts correspondants. Contrôler une copie hors hôte et restaurer sur préproduction selon le [guide des sauvegardes](backups.md). Utiliser un SMTP de test, une file isolée et des données fictives ou anonymisées. Ne pas relancer les planifications réelles sur une copie.
3. **Préparer une nouvelle version dans un répertoire séparé.** Utiliser le commit retenu, installer le verrou et construire le Web et le worker. Installer le navigateur Playwright correspondant. Comparer le schéma à la [migration 0026](../../packages/db/migrations/0026_hosted_plans.sql). Elle ajoute trois tables, leurs contraintes et leurs index. Elle ne supprime ni site ni rapport.
4. **Commencer en mode pilote.** Garder `WEBPROBE_HOSTED_PLANS=0` et `WEBPROBE_STRIPE_LIVE=0`. Laisser les clés Stripe vides. Appliquer les migrations dans l’ordre sur préproduction. Vérifier les deux services, le code par e-mail, la création de site, les droits, la file, les alertes, le PDF et les réponses de `/api/health/live` et `/api/health/ready`.
5. **Évaluer l’effet des quotas.** Après migration et avant activation, exécuter le relevé en lecture seule ci-dessous. Prévenir les organisations concernées et choisir la transition commerciale. Sans droit Pro actif, une organisation passe à un site suivi. L’activation est globale et ne crée aucun abonnement Stripe.
6. **Tester les offres sans encaisser.** Synchroniser `WEBPROBE_HOSTED_PLANS=1` sur les deux processus de préproduction. Contrôler également que les réglages du moteur approfondi correspondent entre les deux services. Vérifier une montée et une descente de formule dans une base de test isolée.
7. **Décider de la mise en service.** Après validation, suivre le [guide d’exploitation](production.md) avec le même commit pour le Web et le worker. Vérifier les tâches en attente, le fonctionnement du navigateur, les journaux, les alertes et les ressources consommées. Découpler l’ouverture des ventes du premier déploiement.

```sql
WITH par_organisation AS (
  SELECT s.organization_id, count(*) AS sites,
         CASE WHEN b.pro_until > now() THEN 10 ELSE 1 END AS places
  FROM sites s
  LEFT JOIN organization_billing b ON b.organization_id = s.organization_id
  GROUP BY s.organization_id, b.pro_until
)
SELECT count(*) FILTER (WHERE sites > places) AS organisations_concernees,
       coalesce(sum(greatest(sites - places, 0)), 0) AS sites_suspendus
FROM par_organisation;
```

**Retour arrière avant encaissements.** Revenir à la version et à la configuration précédentes sur les deux services. Garder les tables additives, contrôler la compatibilité puis vérifier les états de santé. Ne pas restaurer une base ancienne sur les écritures récentes sans avoir identifié les données à conserver.

**Après ouverture des ventes.** Désactiver une variable locale ne résilie aucun contrat chez Stripe. Préserver la réception des notifications et les droits des clients. En cas d’incident de facturation, suspendre les ventes, rapprocher les droits et abonnements avec le prestataire, puis traiter les écarts avant toute bascule vers une version sans gestion de la facturation.

## 6. Conditions avant vente

- Configurer une instance d’essai séparée sur une origine locale et une base distincte. Utiliser uniquement des clés de test et un prix mensuel récurrent de 3 000 centimes en euros, quantité un, taxes incluses (`tax_behavior=inclusive`). Préparer Stripe Tax et le portail client. Le retour est dérivé de `BETTER_AUTH_URL`.
- Stocker `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` et `STRIPE_PRO_PRICE_ID` uniquement côté serveur Web. Raccorder `POST /api/stripe/webhook` aux événements de cycle de vie `customer.subscription.*`, à `checkout.session.completed`, `invoice.paid`, `invoice.payment_failed` et `invoice.voided`. Vérifier la [signature](https://docs.stripe.com/webhooks/signature), les [événements d’abonnement](https://docs.stripe.com/billing/subscriptions/webhooks) et la [configuration fiscale de Checkout](https://docs.stripe.com/tax/checkout).
- Réaliser un achat de test complet, son renouvellement, un impayé, une annulation, une reprise et la répétition de notifications. Tester le portail et la délivrance d’une facture. L’accès Pro requiert un abonnement actif, le prix attendu, une facture payée et une échéance future.
- Valider les mentions de l’éditeur, les conditions commerciales, la résiliation, les règles de confidentialité, le prix TTC et les taxes au regard de la structure qui facturera. Cette étape commerciale et juridique reste ouverte.
- En production, les nouvelles ventes demandent une origine HTTPS, des clés réelles, un accord explicite via `WEBPROBE_STRIPE_LIVE=1`, le mode hébergé et la configuration active du moteur sur les deux services. Le Web et le worker doivent partager les réglages `WEBPROBE_RUNTIME_ENV` et `WEBPROBE_INTERNAL_DEEP_WORKER`. La configuration du Web ne prouve pas que le worker est opérationnel. Le pilote initial doit rester sans encaissement.

## 7. Travaux suivants par ordre de priorité

1. **Avant ouverture** — tester la restauration, les ressources de la VM, le reverse proxy et le trajet complet de l’e-mail sur un domaine contrôlé. Vérifier les destinataires des alertes et l’absence de doubles traitements au changement de version.
2. **Avant facturation réelle** — traiter les cas de remboursement, litige, désynchronisation ou suppression du client Stripe. Prévoir un rapprochement périodique en cas de notification manquée. Décider d’une règle de recrédit en cas d’incident technique. Le code actuel dépend des notifications ou de l’ouverture du portail et de la date d’échéance enregistrée.
3. **Avant augmentation du trafic** — mesurer la latence et la mémoire du worker sur un jeu de sites de test autorisés. Observer le temps d’attente des transactions de facturation pendant les appels Stripe. Le parc reste chargé en mémoire avant pagination, malgré la suppression de requêtes inutiles. Aucune mesure de capacité en production n’a été réalisée.
4. **Après le pilote** — mesurer les passages de l’exemple au premier audit, à la vérification DNS, au premier bilan puis à Pro. Décider du prix définitif à partir des usages et du coût par organisation. Aucune publicité ni collecte de données marketing n’a été lancée.
