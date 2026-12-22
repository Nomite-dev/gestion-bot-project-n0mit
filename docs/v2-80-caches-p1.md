# V2-80 - Coherence des caches P1 et observabilite

## Objectif
Borner de facon unifiee les caches memoire P1 restants inventories dans docs/sharding.md, avec un TTL, une taille maximale et une metrique d'eviction exposee dans /health. Aucune nouvelle commande slash (435 / 223 / 23 inchanges), aucune nouvelle migration (25 inchangees).

## Garde-fou livre
- apps/bot/src/cache-policy.ts : BoundedCache avec TTL et maxEntries normalises et bornes, eviction LRU de la cle la plus ancienne, compteurs hits, misses, expiredEvictions, sizeEvictions et evictions totales.
- Registre interne borne a 100 caches, rapport limite a 50 entrees ; aucune cle, aucune valeur, aucun secret n'est expose.
- cacheHealthReport(now) renvoie ok, caches, totals et items ; expose sous cacheHealth dans /health via index.ts et http.ts.

## Caches P1 branches
| Fichier | Cache | TTL | Taille max |
|---|---|---|---|
| apps/bot/src/bots.ts | bots.prefix | 60 s | 5000 |
| apps/bot/src/bots.ts | bots.prefixPreviews | 120 s | 500 |
| apps/bot/src/bots.ts | bots.automod | 60 s | 5000 |
| apps/bot/src/bots.ts | bots.modules | 60 s | 5000 |
| apps/bot/src/bots.ts | bots.owner | 15 s | 2000 |
| apps/bot/src/bots.ts | bots.logRoutes | 60 s | 5000 |
| apps/bot/src/bots.ts | bots.automodRules | 60 s | 5000 |
| apps/bot/src/bots.ts | bots.tickets | 15 s | 5000 |
| apps/bot/src/bots.ts | bots.levels | 60 s | 5000 |
| apps/bot/src/bots.ts | bots.journal | 60 s | 5000 |
| apps/bot/src/bots.ts | bots.antiraid | 60 s | 5000 |
| apps/bot/src/settings.ts | settings.store / settings.bots / settings.index | 30 s | 5000 |
| apps/bot/src/extension-registry.ts | extensions.guildStates | 30 min | 5000 |
| apps/bot/src/extension-registry.ts | extensions.guildLoadedAt | 10 s | 5000 |
| apps/bot/src/partners-command.ts | partners.profiles | 120 s | 2000 |
| apps/bot/src/partners-notices.ts | partners.notices | fenetre 5 s | 500 |
| apps/bot/src/partners-channels.ts | partners.channels.memory | 10 min | 5000 |
| apps/bot/src/module-alerts.ts | alerts.throttle | cooldown 5 min | 2000 |

## Hors perimetre ou deja conforme
- joinTracker, spamCache et autres etats P0 restent traites par le socle sharding existant.
- pendingPersists reste un ensemble de promesses en vol auto-nettoye apres resolution ; ce n'est pas un cache de lecture.
- moduleStore est un SettingsStore borne ; LICENCE_EXEMPT reste une constante statique sans etat.
- modules/sondages/src/runtime.ts pilote le statut en base sans minuterie memoire dediee.
- Les ensembles seen et seenCommands de chargement des extensions restent locaux au chargement.

## Tests et limites
- Tests Vitest dedies : bornage de taille et eviction LRU, expiration TTL, metriques d'eviction, normalisation des bornes, absence de cle ou valeur dans le rapport, branches AlertThrottle, PartnerNoticeGuard et MemoryPartnerChannelSettingsStore, presence du champ cacheHealth, version 0.3.16 et 25 migrations.
- Les caches restent locaux a chaque instance : le partage Redis et l'invalidation multi-process ne sont pas livres par V2-80.
- Aucun nouveau test Discord reel ni test de charge multi-process n'est execute dans cette livraison.
