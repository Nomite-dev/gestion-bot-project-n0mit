# Note de conception — sharding Discord

## Objectif et état
Préparer le passage à plusieurs shards Discord sans réécrire le runtime actuel. Le socle initial (V2-56) fournissait le calcul du plan et le routage d'une guild vers un shard. V2-74 ajoute le premier garde-fou d'isolation par shard et un inventaire opérationnel des états mémoire à externaliser.

Le mode actuel reste single par défaut : aucune activation automatique du multi-shard. Le garde-fou est volontairement pur et testable ; il n'est pas encore branché sur tous les événements runtime tant que les leases, caches partagés et compteurs atomiques décrits ci-dessous ne sont pas livrés.

## Recommandation
Sous 2 500 serveurs, un seul shard suffit. Au-delà, viser environ 1 000 serveurs par shard, avec un minimum de 2. L'identifiant de shard d'une guild est (snowflake >> 22) modulo le nombre total de shards. Les variables optionnelles SHARD_COUNT et SHARD_IDS permettent de décrire le plan ; sans SHARD_COUNT valide, le plan retombe sur single avec le shard 0.

## Socle livré dans apps/bot/src/sharding.ts
- recommendedShardCount(guildCount) : recommandation Discord, un shard sous 2 500 serveurs puis environ 1 000 serveurs par shard.
- shardIdForGuild(guildId, shardCount) : routage stable d'une guild, repli 0 pour une entrée non numérique.
- buildShardPlan(env) : plan { shardCount, shardIds, totalShards, mode } depuis SHARD_COUNT et SHARD_IDS, doublons et identifiants hors plage écartés.
- shardIdForGuildInPlan(guildId, plan) : routage dans un plan donné.
- shardOwnershipForGuild(guildId, plan) : décision { guildId, shardId, owned, reason } sans exception, avec reason single, owned, foreign-shard ou invalid-guild.
- ShardIsolationGuard : classe sans état global exposant ownership(guildId), shouldHandleGuild(guildId), runIfOwned(guildId, handler) et filterOwnedGuilds(guildIds). runIfOwned n'appelle le handler que si la guild appartient au shard local et retourne un booléen.
- createShardIsolationGuard(env) : construit le garde-fou depuis SHARD_COUNT et SHARD_IDS.

En mode single, toutes les guildes valides sont traitées avec shardId 0. En mode sharded, seules les guildes dont le shard appartient à plan.shardIds sont traitées ; une guild routée vers un autre shard est refusée avec reason foreign-shard et un identifiant non numérique est refusé avec reason invalid-guild. Le garde-fou ne lève jamais et doit être appelé avant tout handler d'événement ou de commande en multi-shard.

Exemple d'intégration futur, à ajouter dans les points d'entrée lorsqu'ils seront shardés :
    const guard = createShardIsolationGuard();
    if (guildId && !guard.shouldHandleGuild(guildId)) return;
    guard.runIfOwned(guildId, () => traiterEvenement(guildId));

## Inventaire des états en mémoire à déplacer vers PostgreSQL ou Redis
Les chemins sont relatifs au dépôt. P0 = bloquant avant de lancer plus d'un shard ; P1 = cache de lecture ou cohérence de configuration ; P2 = état local par conception à agréger plutôt qu'à partager.

### P0 — état critique pour l'isolation multi-shard
| Fichier | État local | Risque multi-shard | Cible |
|---|---|---|---|
| apps/bot/src/bots.ts | giveawayTimer, retentionTimer, boucles setInterval sweepTempRoles et onboarding vers les lignes 769-800 | double clôture de giveaways, double balayage RGPD, rôles temporaires ou accueils traités deux fois | bail unique en base (lease avec expiration) ou job planifié externe ; un seul shard exécute le balayage |
| apps/bot/src/bots.ts | joinTracker, spamCache (fenêtres de timestamps en tableaux) | seuils anti-raid et anti-spam incomplets ou doublés selon le shard | Redis ZSET/Lua atomique par guild ou table avec verrou |
| modules/antiraid/src/detector.ts | SlidingWindowDetector.hits et until | seuils de raid et actions dupliqués | Redis avec fenêtre atomique et clé par bot:guild:action |
| modules/antiraid/src/index.ts | activeIncidents, recent, webhookSeen, sensitiveSeen, pollers | incidents et alertes concurrents, pollers de canaux dupliqués | incident persistant en DB, vues et pollers avec verrou par guild |
| modules/giveaways/src/runtime.ts | timers Map de setTimeout | double tirage et messages de clôture dupliqués | lease par giveaway en DB plus reprise idempotente |
| apps/bot/src/http.ts | attempts, sessions, sessionCsrf | sessions et CSRF non retrouvées entre instances, brute force réparti | Redis avec TTL ou affinité de session vers le shard propriétaire |
| apps/bot/src/http-security.ts | PanelPostRateLimiter.buckets | limiteur POST contourné par bascule entre instances | Redis avec TTL, ou compteur partagé par IP |
| apps/bot/src/manager.ts | faults, cut | disjoncteur de module divergent et redémarrages concurrents | état partagé en DB ou Redis avec horodatage et Canal d'événements |
| apps/bot/src/bots.ts | BotRunner.cut et BotRunner.running | coupures incohérentes côté panneau ; running reste local au processus qui héberge le bot | cut partagé par bot et agrégation IPC de running pour /health et le panneau |
| apps/bot/src/onboarding.ts | pending Set des accueils en cours | relances d'accueil dupliquées | table ou store partagé avec clé bot:guild et verrou |
| apps/bot/src/temproles.ts et apps/bot/src/bots.ts | registre temporaire et sweepTempRoles | rôles non retirés ou doublons | lecture DB avec verrou par serveur, sweep unique par lease |

### P1 — caches de lecture et cohérence de configuration
| Fichier | État local | Risque multi-shard | Cible |
|---|---|---|---|
| apps/bot/src/bots.ts | prefixCache, prefixPreviews, automodCache, moduleCache, ownerCache, logRoutesCache, ruleCache, ticketCache, levelsCache, journalCache, antiraidCache | valeurs périmées ou divergentes selon l'instance | cache partagé avec TTL et invalidation par événement, ou rechargement à la demande depuis PostgreSQL |
| apps/bot/src/bots.ts | moduleStore (SettingsStore) et LICENCE_EXEMPT | configuration locale par instance ; LICENCE_EXEMPT est une constante statique sans état à déplacer | cache partagé invalidable ; conserver LICENCE_EXEMPT local |
| apps/bot/src/settings.ts | SettingsStore.cache | réglages divergents entre shards | cache Redis avec invalidation ou chargement direct DB |
| apps/bot/src/extension-registry.ts | guildStates, guildLoadedAt, pendingPersists | activation d'extension incohérente et écritures concurrentes | ExtensionStateStore en DB déjà branché pour la persistance, cache partagé et sérialisation des écritures par guild |
| apps/bot/src/extensions.ts | ensembles seen et seenCommands temporaires de chargement | doublons de détection au démarrage | acceptable localement au chargement ; vérifier l'unicité globale via registre |
| apps/bot/src/partners-command.ts | partnerProfileCache (TTL 120 s) | fiche partenaire périmée selon l'instance | cache partagé avec TTL court ou invalidation sur événement |
| apps/bot/src/partners-notices.ts | seen Map des signatures de notices | message partenaire réémis en double | clé d'idempotence partagée avec TTL |
| apps/bot/src/partners-channels.ts | rows Map des réglages de canaux | réglages et messages publiés divergents | store partagé avec la persistance ModuleSettings existante |
| apps/bot/src/module-alerts.ts | AlertThrottle.sentAt | alertes module dupliquées | clé partagée avec TTL |
| modules/sondages/src/runtime.ts | reprise et clôture pilotées par le statut DB sans minuterie dédiée | double clôture si deux instances reprennent le même sondage | lease par sondage et transition de statut conditionnelle |

### P2 — état local par conception, à agréger pour la supervision
| Fichier | État local | Traitement multi-shard |
|---|---|---|
| apps/bot/src/bots.ts | running Map des clients Discord, caches Discord.js guilds/channels/roles | chaque shard possède ses clients et ses caches Discord.js ; agréger les métriques via IPC ou le panneau, ne pas partager ces objets |
| apps/bot/src/bots.ts | remindTimer, giveTimer, timers par client | restent locaux au shard propriétaire, mais les jobs planifiés persistants doivent utiliser un lease avant reprise |
| apps/bot/src/manager.ts | modules et commands Map de manifestes chargés | chargement local au processus, cohérent car les manifestes sont versionnés ; agréger l'état de santé |
| apps/bot/src/token-guard.ts | InvalidTokenGuard par BotRunner | local au processus qui gère le bot, à remonter dans /health global |

## Branchements runtime livrés en V2-75
Le socle V2-74 est désormais branché sur des chemins ciblés, sans activation automatique du multi-shard. En l'absence de SHARD_COUNT valide, le plan reste single avec shardCount = 1 et shard 0 : toutes les guildes valides sont traitées comme avant.

### Relais d'événements Partenariats
- VictorHugoPartnersRuntime.handleEvent applique son ShardIsolationGuard (option shardGuard, sinon createShardIsolationGuard depuis l'environnement) avant onEvent et avant de modifier les Maps requests/links. Un événement d'un shard étranger est ignoré et compté dans shardSkippedEvents.
- BotRunner.handlePartnerEvent vérifie shardOwnershipForGuild avant de chercher le bot et transmet guard à processPartnerEvent.
- processPartnerEvent accepte options.guard et renvoie reason foreign-shard sans charger les réglages ni publier de message pour une guild non détenue.

### Gestionnaires de minuteurs et d'expirations
- BotRunner transmet son garde-fou au balayage des rôles temporaires ; sweepExpiredTempRoles conserve les entrées des guildes étrangères sans les retirer.
- Les minuteurs de giveaways ne planifient que les lignes dont la guild est détenue ; recoverGuildGiveaways filtre les lignes persistantes par shard avant reprise.
- recoverPolls filtre de la même façon les sondages persistants.
- Les boucles d'onboarding et les événements GuildCreate, GuildMemberAdd et MessageCreate sont filtrés par shard.
- endGiveaways ignore les lignes dont la guild n'est pas détenue par le processus.
- Le balayage global de rétention n'est armé que sur le shard coordinateur (shard 0) en mode sharded ; isShardCoordinator renvoie true en mode single.

### États mémoire P0 bornés et partitionnés
- ShardedStateMap stocke les clés sous la forme s<shardId>:g<guildId>:<namespace>[:suffixe], refuse les guildes étrangères ou invalides, borne le nombre d'entrées (éviction de la plus ancienne) et ne contient aucune valeur métier exposée.
- automod-spam utilise une ShardedStateMap bornée à 5000 entrées et à 64 horodatages par clé.
- modules/antiraid/src/detector.ts borne SlidingCounter (maxKeys par défaut 5000 et 2000 horodatages par clé) et RaidState (maxEntries par défaut 5000).
- modules/antiraid/src/index.ts partitionne ses clés par shardId, guildId et botId et ignore les guildes étrangères pour les arrivées, le saccage et les pollers d'audit.
- onboarding.ts borne l'ensemble pending à 2000 entrées et partitionne ses clés par shardId, guildId et botId.

### Vérification de cohérence des états
checkShardStateCoherence(plan, snapshots) inspecte des snapshots { name, maxEntries, keys } sans lire les valeurs. Il compte les clés invalides, les clés d'un autre shard, les clés ressemblant à un secret et les débordements de borne. L'inspection s'arrête après maxEntries + 1 clés, donc une énumération défectueuse ne peut pas provoquer de boucle infinie. Le rapport ne renvoie ni clé brute, ni secret, ni valeur.

### Branchements caches P1 livres en V2-80
- BoundedCache (apps/bot/src/cache-policy.ts) borne chaque cache P1 par TTL et maxEntries avec eviction LRU et compteurs expires ou par taille.
- Caches branches : bots.prefix, bots.prefixPreviews, bots.automod, bots.modules, bots.owner, bots.logRoutes, bots.automodRules, bots.tickets, bots.levels, bots.journal, bots.antiraid, settings.store, extensions.guildStates, extensions.guildLoadedAt, partners.profiles, partners.notices, partners.channels.memory et alerts.throttle.
- /health expose cacheHealth avec les totaux et le detail par cache, sans cle ni valeur ni secret. Les caches restent locaux et ne sont pas encore partages via Redis.
- pendingPersists reste un ensemble de promesses en vol auto-nettoye, hors cache TTL.

### Limites restantes avant multi-process réel
Les leases en base pour giveaways, rétention, rôles temporaires et onboarding ne sont pas encore livrés : le branchement actuel filtre et partitionne, mais ne remplace pas un bail atomique. Redis et les compteurs atomiques anti-raid/anti-spam ne sont pas branchés. Les sessions HTTP, CSRF et le limiteur POST restent locaux. Les caches de lecture P1 et les disjoncteurs de modules ne sont pas partagés. Aucun test réel avec deux processus sur la même base n'a été exécuté.

## Plan de migration ordonné
1. Garde-fou d'isolation pur et tests : livré en V2-74 avec ShardIsolationGuard, sans branchement runtime dangereux.
2. Sortir les leases de timers globaux (giveaways, rétention, rôles temporaires, onboarding) vers un job unique avec bail en base.
3. Placer les compteurs anti-raid et anti-spam dans un backend atomique Redis ou des tables avec verrou.
4. Déplacer les sessions, le CSRF et le rate-limit POST dans Redis ou imposer une affinité de session au shard propriétaire.
5. Faire passer les caches de lecture derrière une interface de store partagée avec TTL et invalidation par événement.
6. Brancher le ShardingManager et le garde-fou sur les points d'entrée uniquement après validation de deux instances sur la même base.

## Étapes de validation
- Tests unitaires du socle : recommandation, routage stable, plan depuis l'environnement, repli single, décision d'ownership, filtrage et non-exécution sur un shard étranger.
- Test de charge avec deux instances pointant sur la même base PostgreSQL pour vérifier les leases, l'idempotence et l'absence de double clôture.
- Vérification /health et journaux Render avant et après bascule progressive, avec un shard par instance puis montée contrôlée.
- Contrôle des compteurs slash inchangés 435 / 223 / 23 et absence de nouvelle migration lors des étapes qui n'ajoutent pas de schéma.
