# V2-71 — RGPD, rétention planifiée et liens légaux dans /infos

## Objectif
Compléter le point §3.4 du cahier des charges sans nouvelle commande slash, sans nouvelle migration et sans réécriture globale des fichiers historiques.

## Changements livrés
- `apps/bot/src/gdpr.ts` : export membre enrichi des recours de sanctions (`sanctionAppeal`) ; suppression des recours liés au membre et anonymisation des recours où il est réviseur ; anonymisation des tickets qu il avait pris en charge ; purge `GuildDelete` complétée pour les recours, notes de sanctions, événements de tickets, actions anti-raid, écritures économiques et compteurs de dossiers.
- `apps/bot/src/commands.ts` : la commande `/infos` affiche deux liens vers `/confidentialite` et `/conditions`, construits depuis `PUBLIC_URL` (valeur par défaut du service).
- `apps/bot/src/gdpr.test.ts` et `apps/bot/src/v271-rgpd-infos.test.ts` : vérification de la rétention planifiée (12 catégories, intervalle de 6 h), de l export/suppression membre, de la purge serveur, du branchement `Events.GuildDelete`, des liens `/infos`, de l absence de mojibake UTF-8 et des compteurs slash **435 / 223 / 23**.
- `docs/rgpd.md` : précision sur les liens légaux accessibles depuis `/infos`.

## Vérification
- La politique de rétention reste portée par `data-retention.ts` ; le balayage reste planifié toutes les 6 heures au démarrage puis par intervalle et couvre exactement les 12 catégories déclarées.
- Aucun nouveau modèle Prisma, aucune migration supplémentaire.
- Aucun secret ni fichier `.env` ajouté ; `VH_PARTNER_KEY` n est pas touchée.
- Le branchement `GuildDelete` reste dans `bots.ts` par micro-modification existante, sans réécriture globale.
