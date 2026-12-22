# V2-74 — sharding : inventaire des états mémoire et garde-fou d'isolation

Date : 2026-12-22. Version publique : **0.3.10**. Aucune nouvelle commande slash (435 / 223 / 23), aucune migration.

## Livré
- apps/bot/src/sharding.ts : ajout de shardOwnershipForGuild, ShardIsolationGuard et createShardIsolationGuard.
- Décision d'ownership pure et sans exception : single, owned, foreign-shard ou invalid-guild.
- runIfOwned n'exécute le handler que pour une guild du shard local ; filterOwnedGuilds conserve l'ordre d'entrée.
- docs/sharding.md : inventaire P0/P1/P2 des états en mémoire avec fichier, variable, risque et cible PostgreSQL/Redis, puis plan de migration ordonné.

## Limites
- Le garde-fou n'est pas encore branché dans les handlers runtime : le mode single reste le défaut sûr jusqu'à l'externalisation des leases, caches et sessions.
- Aucun test avec deux instances réelles n'est exécuté dans cette PR ; les tests Vitest couvrent le calcul et l'isolation pure.

## Tests
- apps/bot/src/sharding.test.ts : routage existant, ownership par shard, refus des shards étrangers et identifiants invalides, mode single, plan sans SHARD_IDS.
- apps/bot/src/v274-sharding-isolation.test.ts : garde de version, documentation et présence des helpers.