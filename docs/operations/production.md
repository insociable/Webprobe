# Exploitation de la production

Ce document est le guide d'exploitation de référence de l'instance WebProbe
officielle.

## Emplacement

L'application vit sous le compte `pilot` :

```text
/home/pilot/webprobe/
  releases/<sha-12>/
  current -> releases/<sha-12>
  ops/env
  config/production.env
  config/production-web.env
  config/login.env
  config/stripe.env
  var/backups/db-<UTC>/
```

Le code servi est le répertoire pointé par `current`. Ne pas construire ni
modifier une release déjà active. Les anciens chemins `/srv/webprobe`,
`/srv/agency-saas` et les unités `agency-saas-*.service` sont hérités d'une
machine précédente ; ils ne décrivent plus la production actuelle.

Site public :

```text
https://webprobe.fr
```

Chaîne d'entrée :

1. Cloudflare ;
2. `webprobe-tunnel` (`cloudflared`) vers nginx local ;
3. `webprobe-proxy` nginx sur `127.0.0.1:3000` ;
4. processus Web sur `127.0.0.1:3100`.

Le Web n'écoute pas sur une adresse publique. nginx doit écraser
`CF-Connecting-IP` à partir du saut local `cloudflared` et ne jamais
transmettre une valeur fournie par un client distant.

## Services

Unités utilisateur (`systemctl --user`) :

- `webprobe-db` : PostgreSQL ;
- `webprobe-queue` : Valkey ;
- `webprobe-web` : application Next.js (`127.0.0.1:3100`) ;
- `webprobe-worker` : worker de scans ;
- `webprobe-proxy` : nginx (`127.0.0.1:3000`) ;
- `webprobe-tunnel` : `cloudflared`.

```bash
systemctl --user status webprobe-db webprobe-queue webprobe-web webprobe-worker webprobe-proxy webprobe-tunnel
```

Les unités historiques `agency-saas-web.service` et
`agency-saas-worker.service` restent versionnées dans `infra/systemd/` à titre
legacy.

## Déploiement versionné

Les scripts `ops/deploy.sh` et `ops/rollback.sh` refusent root, acceptent
`--dry-run` et chargent l'environnement avec `. ops/env`. Si le chargeur
réel `/home/pilot/webprobe/ops/env` est présent, il est sourcé en priorité :
il applique `PATH`, `XDG_RUNTIME_DIR` et les quatre fichiers
`config/production.env`, `production-web.env`, `login.env` et `stripe.env`.
Sinon le `ops/env` du dépôt charge ces quatre fichiers dans cet ordre, sans
jamais les afficher.

```bash
cd /chemin/du/checkout
ops/deploy.sh --dry-run
ops/deploy.sh
```

Étapes réelles :

1. identifier le SHA Git et créer `releases/<12 caractères>` ;
2. `pnpm install --frozen-lockfile && pnpm build` dans la nouvelle release ;
3. sauvegarder PostgreSQL dans `var/backups/db-<UTC>` (dump custom, fichier
   `revision`, manifeste SHA-256) ;
4. `pnpm --filter @agency-saas/db db:migrate` ;
5. bascule atomique `ln -sfn … current.tmp && mv -Tf current.tmp current` ;
6. redémarrer uniquement `webprobe-web` et `webprobe-worker` ;
7. smoke tests sur `http://127.0.0.1:3000` avec `Host: webprobe.fr` : `/`,
   `/sign-in`, `/etat-du-service`, `/robot`, `/api/health/ready`, puis un
   POST JSON vide vers `/api/auth/sign-in/email-otp` qui doit répondre 4xx
   (un 5xx déclenche le retour arrière) ;
8. si un smoke échoue, rétablir le symlink précédent et redémarrer Web +
   worker ;
9. conserver les `WEBPROBE_RELEASE_KEEP` dernières releases (défaut 5).

Les scripts ne modifient jamais `WEBPROBE_LEGAL_PAGES_ENABLED` ni
`WEBPROBE_HSTS_MAX_AGE`.

Ne jamais utiliser `reset --hard`, supprimer des données ou modifier une
migration existante pour forcer un déploiement.

## Retour arrière applicatif

```bash
ops/rollback.sh --dry-run
ops/rollback.sh
ops/rollback.sh 0123456789ab
```

Sans argument, le script choisit la release précédente encore présente. Un
retour arrière Git ne inverse pas le schéma PostgreSQL : vérifier que les
migrations déjà appliquées restent compatibles avec l'ancienne version.

## Construction manuelle

Si un script n'est pas utilisé, construire dans une nouvelle release, jamais
dans `current` :

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm --filter @agency-saas/db db:migrate
systemctl --user restart webprobe-web webprobe-worker
```

## Migrations

Les migrations PostgreSQL sont versionnées dans `packages/db/migrations`.
Toujours lire les nouvelles migrations avant exécution. Les manipulations
destructives improvisées en production sont interdites.

La migration `0030_scan_frequency` est additive : fréquence `daily` /
`weekly` / `monthly` et fonctions `next_daily_scan_run`,
`next_monthly_scan_run`, `next_scan_run`. Les plannings existants restent
hebdomadaires.

## Santé et disponibilité

Endpoints :

- `/api/health/live` : disponibilité du processus Web ;
- `/api/health/ready` : état des dépendances requises.

```bash
curl -fsS -H "Host: webprobe.fr" http://127.0.0.1:3000/api/health/ready
curl -fsS https://webprobe.fr/api/health/ready
```

## Logs

```bash
journalctl --user -u webprobe-web -n 200 --no-pager
journalctl --user -u webprobe-worker -n 200 --no-pager
journalctl --user -u webprobe-web -f
```

Ne pas copier de secrets dans une issue, un rapport ou un terminal partagé.

## Adresse cliente et limitation de connexion

Activer `WEBPROBE_TRUST_CF_CONNECTING_IP=1` uniquement sur cette chaîne
locale. L'application ne fait alors confiance à `CF-Connecting-IP` que si
nginx l'a réécrit. `WEBPROBE_TRUSTED_PROXY_IPS` liste les proxys de
confiance, défaut `127.0.0.1,::1`.

Better Auth limite la connexion, l'inscription, la réinitialisation et la
vérification d'e-mail. Les tentatives de connexion sont aussi bornées par
IP + e-mail (5 / 15 min) via Valkey. Si Valkey est indisponible, le
compteur bascule en mémoire du processus et un journal d'erreur est émis :
un échec fermé bloquerait toutes les connexions, y compris celles de
l'exploitant.

## PostgreSQL

PostgreSQL est la source de vérité métier. Avant toute opération de schéma :

- connaître le SHA applicatif ;
- connaître la dernière migration appliquée ;
- lire les migrations candidates ;
- disposer de la sauvegarde `var/backups/db-<UTC>` du déploiement.

## Valkey et BullMQ

Valkey fournit Redis pour BullMQ, la santé du worker et les compteurs de
limitation d'authentification.

## Chromium

Chromium s'exécute dans le worker avec Playwright, sandbox active, sous le
compte non privilégié.

## Nettoyage après suppression de site

Le worker reprend l’effacement des captures via un journal durable. Voir
[`artifact-cleanup.md`](./artifact-cleanup.md).

## Sauvegardes et restauration

Les archives chiffrées quotidiennes restent décrites dans
[`backups.md`](./backups.md). Le déploiement ajoute une sauvegarde locale
non chiffrée du dump custom avant migration, réservée au compte `pilot`.
Répliquer hors hôte selon la même exigence que les archives `age`.

## Fichiers d'environnement

```text
/home/pilot/webprobe/ops/env
/home/pilot/webprobe/config/production.env
/home/pilot/webprobe/config/production-web.env
/home/pilot/webprobe/config/login.env
/home/pilot/webprobe/config/stripe.env
```

Ces fichiers restent hors Git, permissions restrictives. Ne jamais les
afficher. Le chargeur de production pose aussi `PATH` et
`XDG_RUNTIME_DIR` pour `systemctl --user`.

Variables utiles :

- `WEBPROBE_SECRET_ENCRYPTION_KEY`
- `WEBPROBE_UPTIME_MIN_INTERVAL_MINUTES`
- `WEBPROBE_DNS_VERIFY_RESOLVERS`
- `WEBPROBE_TRUST_CF_CONNECTING_IP=1` en production derrière Cloudflare
- `WEBPROBE_TRUSTED_PROXY_IPS` (défaut `127.0.0.1,::1`)
- `WEBPROBE_RELEASE_KEEP` (défaut `5`)
- `WEBPROBE_ROOT` (défaut `/home/pilot/webprobe`)

`WEBPROBE_LEGAL_PAGES_ENABLED` reste désactivé tant que l'identité de
l'éditeur n'est pas complète. Ne pas le modifier depuis les scripts de
déploiement.
