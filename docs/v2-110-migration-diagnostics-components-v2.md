# V2-110 - Diagnostic et passation en Components V2

## Objectif

Migrer les vues de diagnostic et de passation vers Components V2 en conservant
le socle pose par V2-105 a V2-109 : conteneur de type 17, texte de type 10 borne
a 4000 caracteres, 12 emojis Lucide via `appEmoji`, et repli embed garanti par
`sendSpecWithV2Fallback`.

## Vues migrees

| Vue | Commande | Rendu V2 |
| --- | --- | --- |
| Diagnostic serveur | `?diagnostic-serveur` / `/diagnostic-serveur` | `buildDiagnosticV2Text` (controles, references mortes, API Partenariats, verdict de passation, actions recommandees) |
| Statistiques serveur | `?statistiques` / `/statistiques` | `buildStatisticsV2Text` (membres, sanctions, tickets, tirages) |
| Sante et audit du service | `?stats` / `/stats` (owner) | `buildStatsV2Text` (digest `/health`, alertes, compteurs de pilotage, modules coupes) |

## Regles respectees

- Payload strict : `flags: IsComponentsV2` et `components` uniquement, jamais de
  `content`, `embed`, `sticker` ou `poll`. Le marqueur V2 reste confine dans
  `components-v2-compat.ts` ; `diagnostics-v2.ts` ne le cite pas.
- Troncature systematique a 4000 caracteres, avec repli court explicite.
- Masquage strict : chaque ligne traverse `redactSecrets`, et les cles de licence
  `NT-xxxx-xxxx-xxxx-xxxx` sont remplacees par `[licence masquee]`. Aucun jeton,
  cle partenaire ou mot de passe ne peut sortir.
- Aucun marqueur de version (`V2-*`) dans le texte rendu.
- Panneaux structures : quand une vue fournit `v2Text`, le panneau historique
  devient le repli et ses rangees de boutons sont reprises telles quelles dans le
  conteneur V2 (`v2Rows`), donc aucune action n'est perdue.

## Invariants

- Version applicative : `0.4.0`.
- Migrations Prisma : **25**, aucune nouvelle.
- Compteurs slash : **435 disponibles / 223 uniques / 23 ignorees**.
- Emojis d'application : **12**, synchronisation idempotente inchangee.

## Tests

`apps/bot/src/v2110-diagnostics-components-v2.test.ts` couvre la structure V2
(conteneur 17 + texte 10, 12 emojis, payload strict), le comptage et le verdict de
passation, le masquage des secrets, la troncature, le repli embed sur refus
simule (code 50035), le branchement des trois vues et les invariants ci-dessus.

## Limites assumees

Le rendu visuel reel dans le client Discord n'est pas inspecte par les tests ;
la vue passation du panneau web (`#handover`) reste inchangee, Components V2 ne
s'appliquant qu'aux reponses Discord.
