# V2-49 — Persistance Prisma de l’état des extensions par serveur

## Objectif
L’état d’installation et d’activation des extensions était conservé en mémoire dans `ExtensionRuntime`, donc perdu à chaque redémarrage Render. V2-49 le persiste en base pour chaque couple bot + serveur, sans réécriture globale des fichiers existants.

## Données persistées
- Nouveau modèle Prisma `GuildExtensionState` (table `guild_extension_states`), clé primaire composite `(botId, guildId, extensionId)`.
- Colonnes : `installed` (booléen), `enabled` (booléen, activé par défaut), `createdAt`, `updatedAt`.
- Migration SQL : `packages/database/prisma/migrations/20261221160000_v2_49_guild_extension_state/migration.sql`.

## Implémentation
- `extension-registry.ts` : ajout des types `ExtensionScope` / `ExtensionStateStore`, d’une couche d’état par serveur superposée au registre de base, de `loadGuild(botId, guildId)`, `flush()`, et de méthodes (`snapshot`, `quota`, `install`, `uninstall`, `setEnabled`, `isolate`, `runExtension`, `runCommand`, `health`, `helpItems`) acceptant un périmètre serveur optionnel. Sans périmètre, le comportement historique reste inchangé.
- `extension-state-store.ts` : adaptateur `PrismaExtensionStateStore` (upsert par clé composite, lecture filtrée par bot + guilde) et `MemoryExtensionStateStore` pour les tests.
- `commands.ts`, `help.ts`, `extensions-panel.ts`, `bots.ts` : édits ciblés pour charger l’état du serveur avant affichage/aide/exécution et persister les bascules du panneau manager, avec attente de l’écriture.
- Les extensions installées par défaut (`partenariats`, `faq-auto`) restent gratuites et hors quota Free ; `veille-statuts` reste disponible et comptabilisée dans le quota Free (1 extension par serveur), illimité en Premium.
- Isolation par serveur : les clés du garde-fou d’exécution incluent bot + guilde, donc désactivation ou erreur fournisseur sur un serveur n’affecte pas les autres.

## Tests
`apps/bot/src/v249-extensions-persistence.test.ts` vérifie : défauts gratuits hors quota, persistance d’installation et survie à un redémarrage simulé, isolation entre deux serveurs, réactivation persistée, quota Free/Premium par serveur.

## Limites
La migration est appliquée par la CI (`prisma migrate deploy`) et la persistance est validée avec un magasin mémoire ; aucun test n’a été exécuté contre la base Neon de production.
