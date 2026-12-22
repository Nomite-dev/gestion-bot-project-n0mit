# V2-75 — branchement du garde-fou sharding et états P0

- Version publique : 0.3.11. Aucune nouvelle commande slash (435 / 223 / 23), aucune migration Prisma (25 inchangées).
- Repli single par défaut : sans SHARD_COUNT valide, shardCount = 1 et shard 0, le garde-fou laisse passer toutes les guildes valides.
- Branchements : relais Partenariats (runtime, BotRunner, processPartnerEvent), rôles temporaires, giveaways, sondages, onboarding, rétention sur le shard coordinateur, anti-spam et anti-raid.
- États partitionnés : clé s<shardId>:g<guildId>:<namespace>[:suffixe], cartes bornées, anti-raid borné, onboarding en attente borné.
- Contrôle : checkShardStateCoherence vérifie bornes, partition et absence de clés ressemblant à un secret, sans exposer valeurs ni clés brutes et sans boucle infinie.

## Écarts non testés en multi-process
- Aucun lancement réel de deux processus ou shards sur la même base PostgreSQL.
- Pas de bail atomique en base ni de verrou Redis pour les minuteurs et reprises concurrentes.
- Sessions HTTP, CSRF, limiteur POST et caches P1 toujours locaux par instance.
- Les tests couvrent la logique pure et des faux contextes d'exécution, pas le réseau Discord réel.
