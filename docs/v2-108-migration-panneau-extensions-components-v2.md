# V2-108 — Panneau récapitulatif des extensions en Components V2

## Objectif

Migrer le panneau `/extensions` (et son équivalent préfixe) vers Components V2, tout en
garantissant le rendu historique si V2 est indisponible ou refusé. Une seule PR, un seul sujet :
la vue du panneau, sans toucher aux autres vues ni aux fichiers sensibles du noyau.

## Périmètre

| Élément | Fichier | Nature |
|---|---|---|
| Rendu V2 + dispatcher | `apps/bot/src/extensions-panel-v2.ts` | nouveau |
| Socle V2 : rangées d'actions | `apps/bot/src/components-v2-compat.ts` | ajout optionnel `rows` |
| Dispatcher : rangées V2 | `apps/bot/src/components-v2-response.ts` | option `v2Rows` |
| Branchement des 3 points d'envoi | `apps/bot/src/bots.ts` | 3 appels ciblés + 1 import |
| Tests | `apps/bot/src/v2108-extensions-panel-components-v2.test.ts` | nouveau, 6 tests |

`http.ts`, `packs.ts` et `packs3.ts` ne sont pas modifiés : aucun import du nouveau module.

## Rendu V2

- `Container` (type 17) + un `TextDisplay` (type 10) portant tout le récapitulatif :
  installées, disponibles, bientôt disponibles, invalides, quota, domaines de la charte.
- Les 12 émojis Lucide passent par `appEmoji` (repli Unicode systématique quand la
  synchronisation n'a pas encore eu lieu).
- Les rangées de boutons du panneau (`ext:toggle:*`, `ext:refresh`, `ext:api`,
  `ext:api:test:*`) sont conservées **dans le même Container**, après le texte.
- Payload strict : `flags: IsComponentsV2` + `components` uniquement, sans `content`,
  `embeds`, `sticker` ni `poll`.
- Troncature systématique à 4 000 caractères par `truncateComponentsV2Text`.
- Les valeurs dynamiques (nom, message d'erreur) passent par `maskApiValue` (V2-107) :
  une ligne, bornée, jetons longs masqués.

## Repli garanti

`sendExtensionsPanelWithV2Fallback` délègue à `sendSpecWithV2Fallback` :

1. socle V2 absent ou version insuffisante → panneau embed historique (`panel-kit`) ;
2. payload V2 refusé par Discord (ex. 50035) → même panneau embed, avec les boutons ;
3. en cas de succès, aucun embed n'est envoyé.

Le chemin `editReply` (rafraîchissement par bouton) tente V2 puis retombe sur l'édition
embed : un panneau créé en V2 reste éditable en V2, un panneau historique reste éditable
en embed. Aucune régression de fonction.

## Invariants

- Migrations Prisma : **25**, aucune nouvelle.
- Slash : **435 / 223 / 23**, aucun changement de commande.
- Version applicative : **0.4.0**.
- 12 émojis d'application : synchronisation idempotente inchangée.

## Limites connues

- Le rendu visuel réel dans le client Discord n'est pas inspecté par la CI.
- Le repli n'est pas provoqué artificiellement en production ; il est couvert par un refus
  simulé (code 50035) en test.
