# Services systemd WebProbe

La production actuelle tourne sous le compte `pilot` avec des unités
utilisateur. Les fichiers `agency-saas-*.service` de ce dossier décrivent
l'ancienne machine (`/srv/agency-saas`, utilisateur `vboxuser`) et restent
legacy.

## Unités de production

| Unité             | Rôle                             |
| ----------------- | -------------------------------- |
| `webprobe-db`     | PostgreSQL                       |
| `webprobe-queue`  | Valkey                           |
| `webprobe-web`    | Next.js sur `127.0.0.1:3100`     |
| `webprobe-worker` | scans et traitements asynchrones |
| `webprobe-proxy`  | nginx sur `127.0.0.1:3000`       |
| `webprobe-tunnel` | `cloudflared` vers Cloudflare    |

```bash
systemctl --user status webprobe-web webprobe-worker
systemctl --user restart webprobe-web webprobe-worker
journalctl --user -u webprobe-web -n 200 --no-pager
```

Le code servi est `/home/pilot/webprobe/current`. La configuration réelle
est chargée par `/home/pilot/webprobe/ops/env` à partir de
`config/production.env`, `production-web.env`, `login.env` et `stripe.env`,
avec `PATH` et `XDG_RUNTIME_DIR`. Les unités utilisateur de production ne
sont pas toutes versionnées ici ; comparer le chargeur installé avant un
déploiement. Les déploiements passent par `ops/deploy.sh` et
`ops/rollback.sh`.

Ne pas redémarrer `webprobe-db`, `webprobe-queue`, `webprobe-proxy` ou
`webprobe-tunnel` pour un déploiement applicatif ordinaire.

## Unités legacy

- `agency-saas-web.service` / `agency-saas-worker.service` : ancienne
  installation système sous `/srv/agency-saas` ;
- `webprobe-backup.service` / `.timer` : sauvegarde chiffrée quotidienne ;
- `webprobe-backup-restore-check.service` / `.timer` : test de restauration.

Ne pas remplacer une unité de production sans comparer d'abord la version
installée et la version du dépôt.

## Durcissement réseau du worker

Le worker conserve l'accès à Internet public et aux services nécessaires.
PostgreSQL et Valkey restent joignables en loopback. Les contrôles anti-SSRF
applicatifs restent la défense principale.

## Sauvegardes

La procédure `age` est dans `docs/operations/backups.md`. Le déploiement
ajoute `var/backups/db-<UTC>` avant migration.

## Secrets

Les unités ne contiennent aucun secret applicatif. Ne jamais afficher
`production.env`, `production-web.env`, `login.env` ni `stripe.env`.
