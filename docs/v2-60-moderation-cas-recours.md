# V2-60 — Modération : cas numérotés, expirations et recours

## Objectif

Livrer en une seule PR le socle §5 Modération et les tests manquants §14 pour `ping` et `reglement`.

## Numérotation des cas

- Chaque sanction reçoit un `caseNumber` séquentiel par couple bot/serveur, affiché `#1`, `#2`… dans les dossiers et listes.
- Le compteur `GuildCaseCounter` est alloué atomiquement par l’extension Prisma avant chaque création de sanction.
- La migration `20261221180000_v2_60_moderation_cases_appeals` ajoute la colonne, renumérote les sanctions existantes par serveur, pose l’unicité et initialise les compteurs au maximum + 1.

## Expirations persistantes et rattrapage

- Les bannissements temporaires sont enregistrés avec `expiresAt` via l’option `duree` de `/ban` (ou `!ban @membre <minutes> <raison>`).
- Au démarrage et toutes les 60 s, `reconcileExpiredSanctions` lève d’abord les bans temporaires échus sur Discord, puis marque les autres sanctions expirées. Un serveur absent du cache est différé sans perdre le cas.
- Les rôles temporaires restent persistés dans le registre existant. `sweepExpiredTempRoles` retire les rôles échus, y compris après un arrêt, et conserve les entrées d’un serveur indisponible ou d’un retrait en échec pour le prochain passage.

## Recours

- Table `sanction_appeals` reliée à la sanction et à son numéro de cas, statuts `OPEN`, `ACCEPTED`, `REFUSED`, `WITHDRAWN`.
- Sous-commandes ajoutées à `/dossiers` sans créer de nouvelle commande : `recours`, `recours-liste`, `recours-traiter`.
- Un membre ouvre un recours uniquement pour son propre cas ; le staff liste et traite les recours ouverts. Une acceptation révoque la sanction et tente le débannissement si nécessaire. Chaque mutation est inscrite au journal d’audit.

## Tests

- `modules/sanctions/src/v260-expiry-appeals.test.ts` : format des numéros, rattrapage des bans, différé au démarrage, ouverture/doublon/tiers, acceptation et révocation.
- `apps/bot/src/v260-moderation-expiry.test.ts` : balayage des rôles temporaires avec persistance des entrées conservées.
- `apps/bot/src/v260-commands-ping-reglement.test.ts` : faux contexte pour `ping`, faux stockage pour afficher, définir et refuser la modification du règlement.
- Le test UTF-8 V2-59 continue de scanner les nouveaux fichiers.
