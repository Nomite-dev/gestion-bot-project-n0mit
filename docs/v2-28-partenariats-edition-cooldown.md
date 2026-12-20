# V2-28 — Édition de la fiche Partenariats, statut réel et cooldown 429

## Action Discord `Modifier la fiche`
- Nouvelle option du sélecteur `partenariat:action` (libellé court `Modifier la fiche`, réservée à `Gérer le serveur`).
- Le bot charge la fiche réelle via `GET /v1/partners/servers/{guild_id}` puis ouvre le modal `partenariat:fiche`.
- Cinq champs publics préremplis, jamais la clé API : `name` (nom), `pub` (publicité), `invite` (invitation Discord), `open` (`oui`/`non`), `min_members` (membres minimum).
- Validation locale : nom obligatoire (100 caractères max), publicité 1000 caractères max avec neutralisation `@everyone`/`@here`, invitation `discord.gg/...` ou `discord.com/invite/...`, ouverture `oui`/`non`, seuil entier de 0 à 1 000 000.
- Envoi via `PUT /v1/partners/servers/{guild_id}` avec exactement `name`, `pub`, `invite`, `open`, `min_members`. Une publicité ou une invitation vide est envoyée à `null` pour effacer le champ.

## Statut réel de la fiche et de l'API
- Le panneau `?partenariat` n'ajoute plus de champ générique « Aperçu neutre » : l'aperçu reste uniquement derrière le bouton `Aperçu`.
- Fiche publiée : `Code`, `Fiche` = `Publiée`, puis `Nom`, `Publicité`, `Invitation`, `Ouvert aux demandes`, `Membres minimum` selon les données renvoyées par l'API.
- Fiche absente (`404`) : `Code` = `Non inscrit`, `Fiche` = `Non publiée`. Le runtime garde `connected=true` sur un 404 : l'API a répondu, seule la fiche manque.
- `Statut` : état réel du runtime (`API connectée`, `API en attente`, `API configurée`) avec clé toujours masquée `vhp_••••••••`.
- Sur `429`, le panneau n'annonce plus « Non inscrit » : `Code` = `Indisponible`, `Fiche` = `Statut réel indisponible.`, `Statut` = `Cooldown API (429) : réessaie dans 42 s.` (ou `2 min 5 s`, ou `quelques instants` sans `Retry-After`).
- Les autres erreurs sont affichées avec leur code HTTP et un message expurgé (`vhp_…` et `Bearer …` masqués).

## Fichiers
- `apps/bot/src/partners-command.ts` : modal, validation, `performPartnerFicheUpdate`, `preparePartnerEditModal`, `describePartnerError`, panneau et liste sans aperçu générique.
- `apps/bot/src/bots.ts` : branchement ciblé de l'option `modifier` et du modal `partenariat:fiche`.
- `apps/bot/src/partners-vh-runtime.ts` : un 404 reste une API joignable (`connected=true`, `lastError=null`).
- `packages/victor-hugo-partners/src/client.ts` : `getServer`, `putServer`, `deleteServer` assainissent la publicité reçue (`sanitizePartnerProfile`).
- Tests : `apps/bot/src/v228-partners-edit.test.ts` (nouveau) et `apps/bot/src/partenariat-dispatcher.test.ts` (adapté au statut réel).
- Aucune migration Prisma, aucune variable d'environnement, aucun secret, aucune réécriture globale de `bots.ts`, `http.ts`, `packs.ts`, `packs3.ts`.
