# Référentiel unique des commandes

Source de vérité : packages/core/src/command-catalog.ts + buildCommandCatalog(REGISTRY.all()) côté bot. Les tests command-catalog.test.ts et v278-referentiel-garde-fous.test.ts verrouillent les compteurs, les permissions, les statuts, les alias et le plan slash.

## Synthèse au 22/12/2026

- **415 commandes natives uniques** et **415 payloads bot** avant plan ; avec 20 commandes de modules actives, le plan slash compte **435 commandes disponibles, 223 uniques et 23 ignorées** (100 globales + 100 par serveur + 23 ignorées), sans doublon.
- **12 catégories** : Outils 197 · Jeux 70 · Administration 45 · Moderation 29 · Owner 14 · Automod 14 · Serveur 13 · Tickets 12 · Membres 9 · Accueil 6 · Activite 5 · Tirages 1.
- **Permissions** : membre 347 · modérateur 22 · administrateur 43 · propriétaire 3 · personnalisée 0.
- **Statuts** : implémentée 415 · aperçu 0 · à venir 0.
- **Alias** : aucun doublon, conflit ou alias mort. Résolution canonique vérifiée : supprimer-role -> delrole, renommer-role -> renamerole, couleur-role -> rolecolor, ticket-fermer2 -> close.
- **Cohabitation niveau / niveaux** : le registre historique du bot conserve la commande niveau (module logique bot:niveaux), tandis que le nouveau module autonome niveau expose uniquement /progression. Aucun nom de commande n’est partagé.
- **Couverture de l’aide** : aucune commande fantôme dans help.ts ; au moins 400 commandes sont rattachées à une sous-famille et moins de 40 restent hors sous-famille.

## Commandes slash ignorées (23, stables)

annonce-idee, evenement, uuid, outils-nombres, procedure-ban, procedure-unban, procedure-signalement, qui-contacter, ou-est-le-panneau, aide-vocal, aide-giveaway, aide-sondages, aide-annonces, aide-modmail, aide-formulaires, outils-finance, tirage-au-sort, melanger, fibonacci, nombre-premier, ppcm, hexadecimal, romain.

Ces 23 commandes restent accessibles en préfixe et dans l’aide ; elles ne sont pas publiées en slash tant que le surplus Discord de 100 globales + 100 par serveur existe.

## Champs du référentiel

Chaque entrée expose : name, category, description, aliases, usage, permissionLevel, permissionLabel, permissionBits, status, module, options, slash. La recherche multi-critères (searchCommandCatalog) est partagée avec le panneau web.
