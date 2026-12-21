# Note de conception — sharding Discord

## Objectif
Préparer le passage à plusieurs shards Discord sans réécrire le runtime actuel. Le premier socle livré est apps/bot/src/sharding.ts : fonctions pures recommendedShardCount, shardIdForGuild, buildShardPlan et shardIdForGuildInPlan, plus les variables optionnelles SHARD_COUNT et SHARD_IDS.

## Recommandation
Sous 2 500 serveurs, un seul shard suffit. Au-delà, viser environ 1 000 serveurs par shard, avec un minimum de 2. L'identifiant de shard d'une guild est (snowflake >> 22) modulo le nombre total de shards. Le mode actuel reste single par défaut : aucune activation automatique.

## États mémoire à sortir avant le multi-shard
Tout état ci-dessous est local au processus : avec plusieurs shards ou instances, il doit devenir partagé (Redis/Postgres) ou être scopé par shard avec verrou.

| Emplacement | État | Risque multi-shard | Cible |
|---|---|---|---|
| bots.ts | prefixCache, prefixPreviews (TTL court) | incohérence de préfixe entre shards | Redis avec TTL ou chargement à la demande |
| bots.ts | automodCache, moduleCache, ownerCache | valeurs périmées selon l'instance | cache partagé avec invalidation par événement |
| bots.ts | ruleCache, ticketCache, autres Map caches | duplication mémoire et résultats divergents | stores partagés ou cache par guild avec TTL |
| bots.ts | giveawayTimer, timers de fin de giveaways | double clôture si plusieurs instances | bail/lease par guild ou job queue |
| bots.ts | retentionTimer (balayage RGPD) | balayages concurrents | verrou consultatif ou job planifié unique |
| bots.ts | sweepTempRoles et boucle onboarding | courses d'écriture | verrou par guild ou file de tâches |
| bots.ts | LICENCE_EXEMPT, moduleStore, ModuleManager | configuration locale par instance | source DB/partagée et cache invalidable |
| manager.ts | faults, cut | disjoncteur non partagé | état partagé + métriques |
| modules/antiraid | SlidingCounter, RaidState, incidents en cours | seuils et actions dupliqués | Redis (fenêtres glissantes) + persistance incident |
| modules/giveaways | timers runtime et reprise | double tirage | lease par giveaway + relance idempotente |
| modules/sondages | runtime/reprise | double clôture | lease par sondage + statut DB |
| onboarding.ts | pending en mémoire | relances dupliquées | store partagé ou table dédiée |
| temproles.ts | registre temporaire | rôles non retirés ou doublons | lecture DB avec verrou par serveur |
| settings.ts | SettingsStore cache | réglages divergents | cache partagé invalidable |
| extensions/registry | états par guild et dates de chargement | activation incohérente | DB + cache partagé |
| partners/* et notices | caches de canaux, demandes, vus | doublons de messages | Redis/DB avec idempotence |
| http.ts | sessions, CSRF, tentatives, rate-limit | sessions non partagées entre instances | Redis ou session collée au shard |
| module-alerts.ts | AlertThrottle | alertes dupliquées | clé partagée avec TTL |

## Premier socle compatible
1. sharding.ts fournit le calcul du plan et le routage guild vers shard, testé sans dépendance runtime.
2. Les timers globaux doivent être transformés en leases par guild (giveaways, sondages, onboarding, rôles temporaires, rétention).
3. Les caches chauds (préfixe, modules, automod, tickets) passent derrière une interface de store partagée avec TTL et invalidation.
4. Les compteurs anti-raid et l'état de raid migrent vers un backend atomique (Redis Lua/INCR ou table avec verrou).
5. Le ShardingManager ne sera branché qu'après ces étapes ; d'ici là, le mode single reste le défaut sûr.

## Étapes de validation
- Tests unitaires du socle : recommandation, routage stable, plan depuis l'environnement, repli single.
- Test de charge avec deux instances pointant la même DB pour vérifier les leases et l'idempotence.
- Vérification /health et logs Render après bascule progressive.
