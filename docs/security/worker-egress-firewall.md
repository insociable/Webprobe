# Proposition : pare-feu de sortie du worker

Ce document est une proposition. Il ne doit pas être appliqué sur la VM de
production sans l’accord explicite de Sébastien.

Le worker refuse déjà les cibles privées, loopback, link-local, métadonnées et
formes IPv6 compatibles IPv4. Chaque redirection est revalidée, et la connexion
utilise l’adresse IP déjà contrôlée. Il n’existe toutefois pas de pare-feu
système empêchant le processus worker d’atteindre le réseau local
`192.168.1.0/24`.

## Règles nftables proposées

À appliquer uniquement au compte ou au namespace réseau du worker, après
inventaire des destinations légitimes (DNS, PostgreSQL, Valkey, SMTP, HTTPS
public) :

```nft
table inet webprobe_worker_egress {
  chain output {
    type filter hook output priority 0; policy accept;
    ip daddr 192.168.1.0/24 drop
    ip daddr 10.0.0.0/8 drop
    ip daddr 172.16.0.0/12 drop
    ip daddr 127.0.0.0/8 drop
    ip daddr 169.254.0.0/16 drop
    ip6 daddr fc00::/7 drop
    ip6 daddr fe80::/10 drop
    ip6 daddr ::1 drop
  }
}
```

Les services locaux nécessaires au worker (base, Valkey, SMTP) doivent rester
joignables : les autoriser explicitement avant les `drop`, ou placer le worker
dans un namespace où seuls ces pairs existent.

Aucune de ces règles n’est installée par ce dépôt.
