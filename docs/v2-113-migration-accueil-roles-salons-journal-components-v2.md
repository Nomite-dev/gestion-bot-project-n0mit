# V2-113 - Vues accueil, rôles/salons et journal en Components V2

## Objectif

Migrer les vues d'accueil/bienvenue, de rôles et salons, et de journalisation
vers Components V2, avec repli embed garanti, sans toucher aux compteurs, aux
migrations ni aux boutons existants.

## Socle réutilisé

- `components-v2-compat.ts` : Container type 17 + TextDisplay type 10,
  `flags: IsComponentsV2`, troncature bornée à 4000 caractères.
- `components-v2-response.ts` : `sendSpecWithV2Fallback` envoie la vue V2 et
  replie sur l'embed historique si V2 est indisponible ou refusé (50035).
- `appEmoji` : 12 emojis applicatifs Lucide, repli Unicode, synchronisation
  idempotente inchangée.
- `embed-charter.ts` : domaines `accueil`, `serveur` et `administration`.

## Nouveau module `structure-v2.ts`

| Export | Vue couverte |
|---|---|
| `buildWelcomeV2Text` | `guide-bienvenue`, `verifier-accueil` (salon, message, test) |
| `buildWelcomeTestV2Text` | `bienvenue-test` (confirmation d'envoi) |
| `buildChannelListV2Text` | `salons`, `salonsvocaux` (listes bornées) |
| `buildRoleListV2Text` | `roles`, `liste-roles` (rôles + effectif) |
| `buildLogGuideV2Text` | commandes `/logs` (salon de journal et options réelles) |
| `buildJournalTestV2Text` | `verifier-journal` (confirmation de test) |
| `maskStructureText`, `maskStructureId` | masquage ligne par ligne |

Masquage : `redactSecrets` puis licences `NT-*` → `[licence masquee]`, jetons
Discord et `sk-*` → `[masque]`, affectations `clé=valeur` → `clé=[masque]`,
identifiants Discord → `…1234`. Les mentions `<#salon>` et `<@membre>` sont
préservées : elles portent la fonction même de ces vues.

## Branchements ciblés

- `packs3.ts` : `guide-bienvenue` / `verifier-accueil`, `bienvenue-test`,
  `salons`, `salonsvocaux`, `liste-roles`, `verifier-journal`.
- `commands.ts` : `roles` et les commandes du guide journal (`/logs`) qui
  réutilisent `formatLogGuide` sans le modifier.
- `bots.ts`, `http.ts`, `packs.ts` : aucun changement ; la branche générique
  de `bots.ts` honore déjà `spec.v2Text` avec repli embed.

## Garde-fous

- Aucun marqueur `V2-*` dans le texte rendu.
- Payload strict : `components` et `flags` uniquement.
- Invariants : 25 migrations, slash 435 / 223 / 23, version 0.4.0, 12 emojis.
- Test `v2113-structure-components-v2.test.ts` : structure V2, 12 emojis,
  masquage (mentions conservées), troncature 4000, repli 50035, ancres de
  branchement, invariants.
