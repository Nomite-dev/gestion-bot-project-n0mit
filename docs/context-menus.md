# Menus contextuels Discord

## Socle V2-58

Le bot enregistre quatre menus contextuels en plus des commandes de chat (limites Discord distinctes : 5 menus utilisateur et 5 menus message par application) :

-- menu membre **Fiche membre** : identifiant, pseudo, bot, dates de compte et d'arrivee, roles principaux ;
- menu membre **Roles du membre** : nombre de roles et liste triee par position ;
- menu message **Infos message** : auteur, salon, date, identifiant et lien ;
- menu message **Citer le message** : citation du contenu (tronquee) avec auteur et lien.

Les definitions et constructeurs purs vivent dans `apps/bot/src/context-menus.ts`. `CONTEXT_MENU_JSON` est fusionne aux payloads slash dans `bots.ts` et dans le mode legacy `index.ts`, sans modifier le plan de comptage `SLASH_JSON`. Le dispatcher intercepte `isUserContextMenuCommand()` et `isMessageContextMenuCommand()` avant les commandes de chat ; les reponses sont ephemere et rendues via la carte de commande commune. Les tests dedies sont `v258-context-menus.test.ts`.

## Etendre

Ajouter l'entree dans `CONTEXT_MENUS`, un constructeur pur dans le meme module, le branchement dans les deux dispatchers et un cas dans `v258-context-menus.test.ts`.
