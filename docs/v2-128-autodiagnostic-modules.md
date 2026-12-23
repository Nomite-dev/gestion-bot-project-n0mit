# V2-128 - Autodiagnostic interactif par module (0.7.0-E)

## But

Donner une vue d'autodiagnostic par module : chargement, permissions, emojis et latence,
avec seuils, compteurs de synthese et texte Components V2 borne a 4 000 caracteres (repli embed).

## Fichiers

- `apps/bot/src/module-selfcheck.ts`
- `apps/bot/src/v2128-module-selfcheck.test.ts` : 7 tests Vitest.

## Entree

`ModuleSelfCheckInput` : `module`, `label`, `loaded`, `latencyMs`, `permissions` (nom, accordee, requise),
`emojis` (attendus, presents).

## Regles

| Controle | ok | warn | fail |
|---|---|---|---|
| module | charge | - | non charge |
| permissions | toutes accordees | seule une permission facultative manque | une permission requise manque |
| emojis | presents >= attendus | presents < attendus | - |
| latence | <= 250 ms | 250 a 800 ms | > 800 ms |

Un controle sans donnee est classe `inconnu`. Statut d'un module : `degrade` des qu'un controle
est `warn` ou `fail`, sinon `inconnu` s'il reste un controle non mesure, sinon `ok`.

## Synthese

- `runModuleSelfChecks(inputs, { thresholds, checkedAt })` renvoie `{ checkedAt, results, summary: { total, ok, degraded, unknown } }`.
- `buildSelfCheckV2Text(report)` : une ligne par module avec icone, statut, latence et details des controles non verts, tronquee a 4 000 caracteres.
- `buildSelfCheckSpec(report)` : `EmbedSpec` avec `v2Text` et embed de repli (5 modules a signaler au plus), footer `Self-check par module · permissions, emojis, latence`.
- Envoi par `sendSpecWithV2Fallback` : payload strict `flags: IsComponentsV2`, sans `content` ni `embeds`, repli embed sur refus 50035.

## Garde-fous

- Aucune commande slash racine ajoutee (435 / 223 / 23), aucune migration (25), aucun secret.
- Aucun des quatre fichiers coeurs n'est modifie.

## Non couvert par ce lot

Le bouton interactif de relance depuis le panneau config et la collecte reelle des permissions
par module restent a brancher dans un lot ulterieur.
