# Menus contextuels Discord

## Socle V2-58 (lecture)

Le bot enregistre huit menus contextuels en plus des commandes de chat. Discord applique des limites distinctes aux menus contextuels : 5 menus membre et 5 menus message par application. Le bot en utilise 4 de chaque type, soit 8 au total, et conserve donc un emplacement libre par type.

- menu membre **Fiche membre** : identifiant, pseudo, bot, dates de compte et d'arrivee, roles principaux ;
- menu membre **Roles du membre** : nombre de roles et liste triee par position ;
- menu message **Infos message** : auteur, salon, date, identifiant et lien ;
- menu message **Citer le message** : citation du contenu (tronquee) avec auteur et lien.

## Actions V2-76 (moderation controlee)

- menu membre **Dossier membre** : affiche jusqu'a 15 sanctions non revoquees du membre, avec type, date, numero de cas et raison bornee ;
- menu membre **Avertir** : enregistre un avertissement au casier du membre cible, sans nouvelle commande slash ;
- menu message **Signaler le message** : inscrit le signalement au journal d'audit et le transmet au salon de journalisation configure quand il existe ;
- menu message **Supprimer et avertir** : supprime le message cible puis enregistre un avertissement contre son auteur.

Controles appliques avant toute ecriture par evaluateContextMenuAccess : permission Discord Moderer les membres pour Dossier membre et Avertir ; Moderer les membres et Gerer les messages pour Supprimer et avertir ; aucun droit special pour Signaler le message. La hierarchie refuse les cibles egales ou superieures au role le plus haut du moderateur, le proprietaire du serveur, les bots et l'auto-ciblage. Le proprietaire du serveur et le proprietaire du bot beneficient du contournement de permission deja utilise par les commandes ; la hierarchie reste appliquee au proprietaire du bot lorsqu'il n'est pas proprietaire du serveur.

Les definitions et constructeurs purs vivent dans apps/bot/src/context-menus.ts, la decision et l'orchestration dans apps/bot/src/context-menu-actions.ts, et le routeur Discord commun dans apps/bot/src/context-menu-runtime.ts. CONTEXT_MENU_JSON est fusionne aux payloads slash dans bots.ts et dans le mode legacy index.ts, sans modifier le plan de comptage SLASH_JSON. Les deux dispatchers appellent handleContextMenuInteraction.

## Impact exact sur les compteurs slash

Les menus contextuels ne sont pas des commandes de chat et ne passent pas par planSlashSync. Ajouter quatre menus ne change donc aucun compteur : **435 disponibles, 223 uniques et 23 ignorees** restent inchanges, avec 0 nouvelle commande slash et 0 migration. Les 8 menus contextuels sont comptes separement (4 membre, 4 message) sous les limites Discord de 5 et 5 par application.

## Tests et limites

Tests Vitest dedies : v258-context-menus.test.ts pour le socle, v276-context-menus-actions.test.ts pour les controles, les actions et un faux contexte d'interaction. Les limites multi-process, la recette Discord reelle et le rendu client des menus ne sont pas testes en CI.
