# V2-111 - Modération en Components V2

## Objectif

Migrer les vues de modération vers Components V2 en réutilisant le socle posé
par V2-105 à V2-110 : conteneur de type 17, texte de type 10 borné à 4000
caractères, 12 émojis Lucide via `appEmoji`, repli embed garanti par
`sendSpecWithV2Fallback`.

## Vues migrées

| Vue | Commande | Rendu V2 |
| --- | --- | --- |
| Dossier de sanctions d'un membre | `avertissements` (alias `warns`, `warnings`, `casier`, `dossier`, `historique`) | `buildSanctionHistoryV2Text` : total réel, 15 derniers cas, type, date, motif masqué |
| État de l'automod | `automod-etat` | `buildAutomodStateV2Text` : activation, invitations, liens, seuil de mentions, mots bloqués, rôles exemptés |
| État de l'antiraid | `antiraid-etat` | `buildAntiraidStateV2Text` : activation et seuil d'arrivées par minute |

## Règles respectées

- Payload strict : `flags: IsComponentsV2` et `components` uniquement, jamais de
  `content`, `embed`, `sticker` ou `poll`. Le marqueur V2 reste confiné dans
  `components-v2-compat.ts` ; `moderation-v2.ts` ne le cite pas.
- Troncature systématique à 4000 caractères, avec borne courte explicite pour
  les usages compacts.
- Masquage strict : `redactSecrets`, licences `NT-*`, jetons Discord, clés
  `sk-*`, affectations `clé=valeur`, et identifiants Discord réduits à leurs
  quatre derniers chiffres (`…5678`).
- Aucun marqueur de version (`V2-*`) dans le texte rendu.
- Boutons et menus conservés : `automod-etat` et `antiraid-etat` sont des
  panneaux structurés, donc le panneau historique devient le repli et ses
  rangées d'actions sont reprises telles quelles dans le conteneur (`v2Rows`).
  Le dossier de sanctions n'a pas d'action associée, il suit le chemin carte.
- Aucune modification de `http.ts`, `packs.ts`, ni réécriture globale de
  `bots.ts`, `commands.ts` ou `packs3.ts` : seuls trois branchements ciblés.

## Invariants

- Version applicative : `0.4.0`.
- Migrations Prisma : **25**, aucune nouvelle.
- Compteurs slash : **435 disponibles / 223 uniques / 23 ignorées**.
- Emojis d'application : **12**, synchronisation idempotente inchangée.

## Tests

`apps/bot/src/v2111-moderation-components-v2.test.ts` couvre la structure V2
(conteneur 17 + texte 10, 12 émojis, payload strict), les états automod et
antiraid sans valeur trompeuse, le masquage des jetons, licences et identifiants,
la troncature, le repli embed sur refus simulé (code 50035), le branchement des
trois vues et les invariants ci-dessus.

## Limites assumées

Le rendu visuel réel dans le client Discord n'est pas inspecté par les tests ;
le repli n'est pas provoqué volontairement en production. Les vues de tickets et
d'extensions restent à migrer.
