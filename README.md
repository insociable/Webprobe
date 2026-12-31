# WebProbe

> Audit, monitoring et analyse technique de sites web.

WebProbe analyse des sites web publics afin de faire ressortir des constats techniques sur leur disponibilité, leur configuration HTTP, leur sécurité, leur comportement navigateur, leur accessibilité et certains éléments de performance ou de référencement.

L'instance officielle actuellement déployée est : `https://webprobe.fr`.

## Pilote et service hébergé

Par défaut, le pilote et les installations autonomes conservent le fonctionnement communautaire, sans quotas commerciaux ni facturation. La [revue du 28 décembre 2026](docs/operations/audit-webprobe-2026-12-28.md) présente la migration, les vérifications et la procédure de retour arrière.

Pour une instance hébergée, appliquer les migrations puis synchroniser `WEBPROBE_HOSTED_PLANS=1` sur le Web et le worker. La formule gratuite comprend un site et un audit approfondi par mois. Pro, proposé à 30 € TTC par mois et par organisation, porte ces limites à dix et inclut les seuils par site et les bilans mensuels personnalisés. Les paiements demandent une configuration Stripe séparée. Les rapports publics restent soumis à leur propre politique de conservation.

- `/exemple` présente un bilan fictif accessible sans compte.
- `/abonnement` indique l’utilisation de chaque organisation et les moyens de gérer son offre.
- La fiche d’un site donne accès au bilan mensuel pour Pro et l’édition communautaire.

## Fonctionnalités principales

### Scan standard

Le Scan standard est destiné au contrôle courant et au monitoring d'un site. Il collecte notamment des informations HTTP, TLS, en-têtes, liens, comportement navigateur, JavaScript, accessibilité et capture visuelle lorsque celle-ci est activée.

Les sites vérifiés peuvent être suivis dans le temps afin de comparer les résultats, planifier des scans et déclencher les notifications prévues par l'application.

### Audit approfondi

L'Audit approfondi utilise le mode interne `verified_deep_audit` et un moteur distinct du parcours standard. Il analyse actuellement onze contrôles :

- observation HTTP ;
- observation navigateur ;
- TLS ;
- en-têtes de sécurité ;
- Content Security Policy ;
- cookies ;
- ressources ;
- endpoints observés ;
- formulaires ;
- métadonnées navigateur ;
- performance observée en laboratoire, indépendante du Score Deep de sécurité.

L'Audit approfondi reste non destructif : il ne soumet pas de formulaire, ne lance pas de recherche par dictionnaire et n'effectue pas de pentest agressif. Son périmètre réseau est strict, les transports sont protégés contre les SSRF et l'exécution est bornée par des budgets de requêtes, pages, octets, DNS, TLS et durée.

Un Audit approfondi exige une preuve TXT de propriété durable et revérifiée juste avant le réseau. Un ancien `verifiedAt` seul ne suffit pas. Lorsqu’un grant Deep DNS dédié existe, il est aussi revalidé et son identité participe au fencing de l’exécution.

WebProbe ne réalise pas de balayage arbitraire de ports TCP ou UDP. Les contrôles réseau restent bornés à la surface HTTP(S) autorisée par l'URL, au DNS nécessaire et aux transports navigateur/HTTP gardés ; une cartographie de ports doit être réalisée séparément avec une autorisation explicite.

### Technologies et vulnérabilités connues

Les scans peuvent construire un inventaire passif à partir de signaux réellement observés dans les en-têtes HTTP et le navigateur. La détection couvre notamment nginx, Apache HTTP Server, PHP, Cloudflare, WordPress, Drupal, Joomla, Next.js et Express selon les preuves disponibles.

Les produits explicitement corrélables sont rapprochés des données NVD et CISA KEV. WebProbe distingue les correspondances confirmées des résultats « à vérifier » lorsque la version est inconnue, partielle ou que le contexte ne permet pas de conclure.

Les CVE bloquées par une version inconnue sont regroupées par technologie. Un propriétaire ou administrateur peut déclarer la version installée une fois pour comparer tout le lot au catalogue NVD : versions affectées, exclusions par version et cas encore incertains restent distincts. La déclaration est liée à l’observation courante et doit être reconfirmée après un nouveau scan ; les rapports historiques conservent leurs preuves d’origine.

La recherche historique NVD est ciblée sur les technologies réellement observées : WebProbe n'importe pas aveuglément toute la base NVD et n'invente aucun CPE. Une absence de correspondance ne constitue jamais une garantie d'absence de vulnérabilité.

## Score Deep

Le rapport Deep peut afficher un score sur 100 calculé à partir des constats réellement observés. Les contrôles de sécurité ont des pénalités et plafonds plus importants que les contrôles informatifs.

Une couverture incomplète limite le score maximal afin qu'un contrôle non exécuté ne soit pas interprété comme un résultat favorable.

Le Score Deep est un indice de synthèse. Il ne constitue ni un pourcentage de sécurité, ni une preuve d'absence de vulnérabilité, ni une certification.

## Architecture

Le dépôt est un monorepo TypeScript géré avec pnpm et Turborepo.

- `apps/web` : interface Web, API, authentification et orchestration applicative ;
- `apps/worker` : exécution des scans, BullMQ, Chromium et traitements asynchrones ;
- `packages/contracts` : contrats et schémas partagés ;
- `packages/security` : validation des cibles et primitives de sécurité réseau ;
- `packages/db` : schéma PostgreSQL, accès aux données et migrations ;
- `infra/compose.yaml` : dépendances d'infrastructure pour l'environnement local.

PostgreSQL est la source de vérité. Valkey est utilisé par BullMQ et pour l'état opérationnel éphémère. Chromium est piloté avec Playwright par le worker.

## Sécurité

Les principaux invariants sont :

- validation des URL, DNS et adresses IP avant connexion ;
- refus des destinations privées, loopback, link-local, multicast et metadata cloud ;
- revalidation des redirections et épinglage de l'adresse publique validée ;
- périmètre strict pour l'Audit approfondi ;
- Chromium exécuté sans privilège avec sandbox active ;
- proxy et transports applicatifs contrôlés ;
- budgets de réseau, durée et concurrence ;
- lease et fencing PostgreSQL pour les tentatives Deep ;
- isolation des données par organisation ;
- secrets conservés hors du dépôt ;
- artefacts sensibles non servis directement comme fichiers statiques.

Voir `SECURITY.md` pour les détails.

## Installation locale

Prérequis :

- Node.js 24 ;
- pnpm 10 ;
- Docker avec Docker Compose.

```bash
cp .env.example .env
# Définir les secrets locaux et aligner les mots de passe dans DATABASE_URL et REDIS_URL.
# Renseigner les variables du Web dans apps/web/.env.local, sans les committer.
pnpm install --frozen-lockfile
pnpm infra:up
# Attendre que PostgreSQL et Valkey soient prêts.
pnpm --filter @agency-saas/db db:migrate
pnpm typecheck
pnpm test
# Installer aussi le navigateur du worker, voir ci-dessous.
pnpm dev
```

Pour installer Chromium pour le worker :

```bash
PLAYWRIGHT_BROWSERS_PATH=.playwright-browsers \
  pnpm --filter @agency-saas/worker exec playwright install chromium
pnpm --filter @agency-saas/worker smoke:browser
```

La configuration est décrite dans `.env.example`. Les secrets réels ne doivent jamais être versionnés.

## Vérifications du dépôt

Les commandes principales sont :

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Les tests d'intégration PostgreSQL et Valkey nécessitent leur environnement dédié. Les modifications purement documentaires ne nécessitent pas systématiquement l'exécution de toute la suite applicative.

## Production

Pour l’instance officielle `https://webprobe.fr`, le code servi est `/home/pilot/webprobe/current`, les releases sont sous `/home/pilot/webprobe/releases/<sha-12>` et la configuration est chargée par `/home/pilot/webprobe/ops/env` (`config/production.env`, `production-web.env`, `login.env`, `stripe.env`). Les unités utilisateur sont `webprobe-web` et `webprobe-worker`. Les chemins `/srv/webprobe` et les unités `agency-saas-*.service` sont legacy.

Les procédures d'exploitation, de déploiement, de diagnostic et de retour arrière sont documentées dans `docs/operations/production.md`.

## Coûts d'infrastructure

L'exploitation d'une instance WebProbe nécessite une infrastructure adaptée. Selon l'hébergement retenu, cela peut inclure les coûts d'un serveur ou d'une VM, du domaine, du stockage et des sauvegardes, de l'envoi d'e-mails et d'éventuels services tiers.

## Documentation

- `SECURITY.md` : modèle de sécurité et limites ;
- `docs/architecture/v3-scan-engine.md` : architecture du moteur Deep ;
- `docs/operations/artifact-cleanup.md` : effacement des captures après suppression, reprise et surveillance.
- `docs/operations/production.md` : guide d’exploitation de la production ;
- `docs/operations/v3-deep-activation.md` : exploitation du mode Deep ;
- `docs/operations/health.md` : santé, disponibilité et diagnostics ;
- `docs/security/public-audit.md` : modèle de sécurité de l’Audit public ;
- `docs/architecture/vulnerability-intelligence.md` : inventaire passif, corrélation CVE/KEV et bootstrap NVD ciblé V3.2.

## Licence

WebProbe est distribué sous licence **GNU Affero General Public License v3.0 uniquement (AGPL-3.0-only)**. Voir `LICENSE`.
