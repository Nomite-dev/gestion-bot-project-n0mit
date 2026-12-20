# Synchronisation des commandes slash

## Limites Discord

- 100 commandes de chat **globales** par application ;
- 100 commandes de **serveur** (guild commands) par serveur.

Le registre n0mit GestionBot -Ext expose 437 commandes (plus celles des modules charges). Un seul appel `application.commands.set()` ne peut donc pas tout publier.

## Strategie en place

`planSlashSync()` dans `apps/bot/src/slash-sync.ts` :

1. concatene les commandes des modules puis les payloads du bot (`SLASH_JSON`), les modules d'abord ;
2. dedoublonne par nom, le premier gagne ;
3. place les 100 premieres commandes uniques en global ;
4. place les 100 suivantes en commandes de serveur, publiees sur chaque serveur ;
5. liste le reste dans `skipped` avec une raison explicite.

Le nombre de commandes non publiees en slash est journalise au demarrage (avertissement avec le nombre et les noms) et expose par le registre (`overSlashLimit` dans les diagnostics / `/health`).

Aucune commande n'est perdue : le prefixe et l'aide par categories couvrent tout le registre, et chaque commande publiee en slash reste aussi utilisable en prefixe.

## Ajouter une commande sans casser la synchro

- un nom unique, un alias sans collision ;
- si la commande doit etre en slash, verifier qu'elle reste dans les 100 globales (+ modules) ou les 100 de serveur ;
- les tests `slash-sync.test.ts` verifient que la somme global + serveur + skipped egale le total.
