# V2-124 - Regles d'automatisation conditionnelles (0.7.0-A)

## But

Poser un moteur isole, pur et testable pour des regles conditionnelles d'automatisation :
conditions combinables, dry-run (aucune action reelle) et apercu Components V2 avec repli embed.

## Fichiers

- `apps/bot/src/automation-rules.ts` : moteur et apercu, aucune dependance Discord ni base.
- `apps/bot/src/v2124-automation-rules.test.ts` : 9 tests Vitest.

## Modele

- `ConditionalRule` : `id`, `name`, `enabled`, `match` (`all` par defaut ou `any`), `conditions`, `actions`, `cooldownSec`, `priority`.
- `RuleCondition` : `field` (content, authorName, channelName, messageLength, authorAgeDays, hasAttachment, isBot, hour, memberRoles), `operator`, `value`, `caseSensitive`, `negate`.
- Operateurs : `equals`, `not_equals`, `contains`, `not_contains`, `starts_with`, `ends_with`, `in`, `not_in`, `gte`, `lte`, `exists`.
- Actions declarees (jamais executees ici) : `repondre`, `supprimer_message`, `avertir`, `ajouter_role`, `retirer_role`, `journaliser`, `notifier_staff`, `ouvrir_ticket`.

## Dry-run

`planConditionalRules(rules, facts, { now, lastRunAt })` :

1. tri par priorite decroissante puis ordre d'entree ;
2. regle desactivee -> `desactivee` ; aucune condition -> `aucune_condition` ; conditions non remplies -> `conditions_non_remplies` ;
3. cooldown actif -> `cooldown_actif` avec `retryAt` calcule ;
4. sinon la regle entre dans `matched` avec ses actions, et `dryRun: true` est toujours renvoye.

Chaque evaluation conserve une trace par condition (`field`, `operator`, `ok`, `detail` masque).

## Masquage et apercu

- `maskRulePreview` : jetons Bearer, liens postgres, identifiants NT-xxxx, cles sk_live_/gsk_/ghp_/xoxb-, jetons a trois segments, retrait des caracteres de controle, neutralisation de `@everyone` et `@here` (espace de largeur nulle).
- `buildRuleDryRunSpec` : renvoie un `EmbedSpec` avec `v2Text` borne a 4 000 caracteres (troncature avec ellipsis) et un embed de repli (titre, description, 5 champs, pied de page).
- L'envoi reel passe par `sendSpecWithV2Fallback` : payload strict `flags: IsComponentsV2` + `components`, sans `content` ni `embeds` ; refus 50035 -> repli embed.

## Garde-fous

- Aucune commande slash racine ajoutee (435 / 223 / 23 inchanges).
- Aucune migration (25 inchangees), aucun secret, aucun acces reseau.
- Aucun des quatre fichiers coeurs n'est modifie.

## Non couvert par ce lot

Le branchement dans le menu config du bot et l'execution reelle des actions restent a faire
dans un lot ulterieur : ce lot livre uniquement le moteur et son apercu.
