# V2-126 - Planificateur d'annonces et de rappels dedupliques (0.7.0-C)

## But

Calculer un plan d'envoi sur pour des annonces et des rappels : anti-doublon, fenetre d'echeance,
controle des permissions du salon cible, recurrence et apercu Components V2 avec repli embed.
Aucun envoi Discord n'est effectue par ce module.

## Fichiers

- `apps/bot/src/announcement-planner.ts`
- `apps/bot/src/v2126-announcement-planner.test.ts` : 8 tests Vitest.

## Modele

- `AnnouncementItem` : `id`, `kind` (annonce, rappel), `channelId`, `content`, `dueAt` (ms epoch), `recurrence` (unique, quotidien, hebdomadaire, mensuel), `dedupKey`, `mentionEveryone`, `createdBy`.
- `ChannelAccess` : `view`, `send`, `embedLinks`, `mentionEveryone`, `archived`.
- Valeurs par defaut : horizon 1 h, tolerance de retard 5 min, 5 envois par execution.

## Anti-doublon

`announcementDedupKey(item)` : cle explicite si fournie, sinon `kind:channelId:contenu normalise`
(80 caracteres), suffixee par `@dueAt` pour les recurrences.
Le plan ecarte `deja_envoyee` (cle deja dans `seen`), `doublon` (meme cle dans le lot), `contenu_vide`.

## Fenetre et permissions

- `hors_horizon` si `dueAt > now + horizonMs` ; `en_retard` si `dueAt < now - lateToleranceMs`.
- `checkAnnouncementPermissions(item, access)` : `salon_inaccessible`, `envoi_refuse`, `liens_embed_refuses`, `mention_everyone_refusee`, `salon_archive`.
- Un salon sans instantane de permissions est ecarte (`permissions`).
- Au-dela de `maxPerRun`, l'echeance est ecartee avec le motif `limite`.

## Recurrence

`nextOccurrenceAt(dueAt, recurrence, after)` : quotidien (+1 j), hebdomadaire (+7 j), mensuel (meme jour du mois suivant, report automatique par Date.UTC). Un rappel mensuel au 31 peut glisser au debut du mois suivant : limite connue de Date.UTC.

## Apercu

`buildAnnouncementPlanSpec(plan)` : `EmbedSpec` avec `v2Text` borne a 4 000 caracteres, entrees masquees
(`@everyone` / `@here` neutralises, 160 caracteres), 5 champs au plus et footer
`Anti-doublon actif · permissions verifiees`. Envoi via `sendSpecWithV2Fallback` (payload strict
`flags: IsComponentsV2`, sans `content` ni `embeds`, repli embed sur refus 50035).

## Garde-fous

- Aucune commande slash racine ajoutee (435 / 223 / 23), aucune migration (25), aucun secret.
- Aucun des quatre fichiers coeurs n'est modifie.

## Non couvert par ce lot

Le stockage persistant des elements planifies, le declencheur periodique et l'envoi reel
restent a brancher dans un lot ulterieur.
