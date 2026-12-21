# Synchronisation des commandes slash

## Limites Discord

- 100 commandes de chat **globales** par application ;
- 100 commandes de **serveur** (guild commands) par serveur.

Le registre n0mit GestionBot -Ext expose 415 commandes uniques (plus celles des modules charges). Un seul appel `application.commands.set()` ne peut donc pas tout publier.

## Strategie en place

`planSlashSync()` dans `apps/bot/src/slash-sync.ts` :

1. concatene les commandes des modules puis les payloads du bot (`SLASH_JSON`), les modules d'abord ;
2. dedoublonne par nom, le premier gagne ;
3. regroupe les commandes proches en parents a sous-commandes (`slash-groups.ts`), sans jamais ecraser un parent deja present ;
4. place les 100 premieres commandes uniques en global ;
5. place les 100 suivantes en commandes de serveur, publiees sur chaque serveur ;
6. liste le reste dans `skipped` avec une raison explicite.

## Regroupement parent / sous-commandes

Discord accepte au maximum 25 sous-commandes par parent. Le premier lot V2-57 replie les conversions d'unites et les transformations de texte sous quatre parents : `convertir` (20 sous-commandes), `convertir-temps-donnees` (10), `transformer` (22) et `encoder` (7). Le second lot V2-58 ajoute neuf parents de gestion et d'outils : `mod` (25), `gestion-tickets` (10), `gestion-roles` (19), `gestion-salons` (11), `configuration` (24), `protection` (18), `eco` (14), `calculs` (25) et `outils-texte` (25). Le lot V2-64 ajoute `outils-finance` (4), `outils-dates` (2) et `outils-nombres` (7) ; V2-65 rattache la commande module `rappel` à `outils-dates` (3 sous-commandes) et publie ainsi ce parent. Le plan conserve **23 commandes ignorées** sous le seuil de 30. V2-66 vérifie que `outils-finance` (4 sous-commandes) et `outils-nombres` (7) ne peuvent pas être repliés dans `calculs`, déjà saturé à 25/25 : ils restent deux parents distincts documentés dans ces 23 ignorées, sans nouvelle commande ni hausse du total. Les commandes d'origine restent disponibles en prefixe et dans l'aide ; le slash les expose via `/parent sous-commande` et le dispatcher resout l'enfant puis aplatit ses options.

Le nombre de commandes non publiees en slash est journalise au demarrage (avertissement avec le nombre et les noms) et expose par le registre (`overSlashLimit` dans les diagnostics / `/health`).

Aucune commande n'est perdue : le prefixe et l'aide par categories couvrent tout le registre, et chaque commande publiee en slash reste aussi utilisable en prefixe.

## Ajouter une commande sans casser la synchro

- un nom unique, un alias sans collision ;
- si la commande doit etre en slash, verifier qu'elle reste dans les 100 globales (+ modules) ou les 100 de serveur ;
- les tests `slash-sync.test.ts`, `v257-slash-groups.test.ts` et `v258-slash-groups.test.ts` verifient que global + serveur + skipped egale le total apres regroupement, que les sous-commandes restent sous 25 et qu'aucune commande groupee ne fuit en double.
