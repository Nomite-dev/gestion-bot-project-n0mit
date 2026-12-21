# V2-44 — Partenariats : effectif Discord fiable et resynchronisation

## Cause racine du 409 « tu en as 0 »
- Le PUT d'édition (`Modifier ma fiche`) n'envoyait que `name`, `pub`, `invite`, `open`, `min_members` : l'effectif n'était pas dans le corps et l'API remettait la fiche à 0.
- Le contrat du bot utilisait seulement l'alias `members`, alors que l'API expose aussi `member_count`. Le client et le bot envoient désormais les deux alias avec la même valeur.
- Les trois écritures sont couvertes : auto-initialisation sur 404, `Modifier ma fiche` et `Actualiser` (resynchronisation si l'effectif API diffère de Discord).

## Correctifs
- `partnerMemberCount` / `normalizeMemberCount` : un effectif absent ou nul n'est jamais inventé ni envoyé à 0 ; côté Discord, seul un entier strictement positif est propagé.
- `PUT /v1/partners/servers/{guild_id}` : `members` et `member_count` portent l'effectif Discord courant (ex. 134).
- `Modifier ma fiche` : le modal conserve ses cinq champs et ajoute l'effectif Discord au PUT.
- `Actualiser` : resynchronise automatiquement la fiche si son effectif API diffère de Discord, sinon aucun PUT inutile.
- `Synchroniser ma fiche` : bouton dédié (et bouton dans la réponse éphémère 409) qui relit la fiche, conserve `name`, `pub`, `invite`, `open`, `min_members`, puis renvoie l'effectif Discord.
- Le panneau affiche `Membres (API)`, `Effectif Discord` et signale l'écart ; aucune clé n'est journalisée ou affichée.
- 409 enrichi : seuil requis, `Détail API : X membre(s) / Discord : Y membre(s)` et action `Synchroniser ma fiche`.
- Les réponses JSON `member_count` sont normalisées vers `members` (et inversement) pour l'affichage.

## Tests
- Nouveau fichier `apps/bot/src/v244-partners-member-count.test.ts` : normalisation des alias, auto-init 404, édition, refus d'envoyer 0, resynchronisation, `onlyIfStale`, 409 enrichi, bouton panneau et concordance.
- Attentes des tests V2-28 et V2-38 mises à jour pour les deux alias.

## Limites
- Aucun appel réel à l'API Partenariats en CI (fetch simulé) ; recette Discord live à faire après déploiement.
