# Référentiel unique des commandes

Source de vérité : `packages/core/src/command-catalog.ts` + `buildCommandCatalog(REGISTRY.all())` côté bot. Les tests `command-catalog.test.ts` (core + bot) verrouillent les compteurs, les permissions, les statuts et l’absence de doublons ou d’alias morts.

## Synthèse au 20/12/2026

- **437 commandes uniques**, **437 payloads slash** (100 globales + 337 par serveur).
- **12 catégories** : Outils 196 · Jeux 71 · Administration 55 · Moderation 38 · Serveur 14 · Automod 14 · Owner 13 · Tickets 13 · Membres 11 · Accueil 6 · Activite 5 · Tirages 1.
- **Permissions** : membre 351 · modération 25 · administration 58 · propriétaire 3.
- **Statuts** : implémentée 436 · aperçu 1 (`rolemenu`) · à venir 0.
- **Nettoyage** : deux alias morts retirés — `mute -> tempmute` (masqué par la commande réelle `tempmute`) et `roledel -> delrole` (masqué par `delrole`). Les noms techniques des commandes restent inchangés.
- **Cohabitation niveau / niveaux** : le registre historique du bot conserve la commande `niveau` (module logique `bot:niveaux`), tandis que le nouveau module autonome `niveau` expose uniquement `/progression`. Aucun nom de commande n’est partagé.
- **Écart catalogue affiché** : les sous-familles de `help.ts` référencent toutes des commandes réelles ; 32 commandes restent hors sous-famille et doivent être rattachées lors de la refonte UX de l’aide (vague 2).

## Champs du référentiel

Chaque entrée expose : `name`, `category`, `description`, `aliases`, `usage`, `permissionLevel`, `permissionLabel`, `permissionBits`, `status`, `module`, `options`, `slash`. La recherche multi-critères (`searchCommandCatalog`) est partagée avec le panneau web.
