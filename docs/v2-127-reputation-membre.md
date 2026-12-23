# V2-127 - Reputation membre opt-in et recompenses boutique dynamiques (0.7.0-D)

## But

Un module pur de reputation fondee sur l'accord explicite du membre : gain de points avec cooldown,
echange contre des recompenses de boutique, roles temporaires qui expirent et masquage des identifiants.

## Fichiers

- `apps/bot/src/member-reputation.ts`
- `apps/bot/src/v2127-member-reputation.test.ts` : 8 tests Vitest.

## Regles par defaut

| Evenement | Points | Cooldown |
|---|---|---|
| entraide | +3 | 10 min |
| signalement_valide | +5 | 1 h |
| participation | +1 | 5 min |
| suggestion_acceptee | +10 | 24 h |
| sanction | -5 | aucun |

`applyReputationEvent(profile, event, { now, rules })` refuse si `optIn` n'est pas vrai (`opt_in_absent`),
si la regle est absente ou desactivee, ou pendant le cooldown (`cooldown` + `cooldownUntil`).
Les points ne descendent jamais sous zero.

## Recompenses

- `ReputationReward` : `id`, `label`, `cost`, `kind` (role_temporaire, role_permanent, avantage), `roleId`, `durationHours`, `enabled`.
- `redemption` par `redeemReputationReward(state, reward, { now, cooldownSec })` : motifs `cout_invalide`, `recompense_desactivee`, `cooldown`, `role_manquant`, `duree_manquante`, `role_deja_actif`, `points_insuffisants`.
- Un role temporaire cree une gratification avec `expiresAt = now + durationHours` ; un role permanent a `expiresAt: null` ; un avantage n'a pas de role.
- `splitReputationGrants(grants, now)` separe actives et expirees et liste les roles a retirer (`rolesToRemove`).

## Masquage

- `maskReputationUser` : trois caracteres, ellipsis, trois caracteres ; `***` si l'identifiant est court.
- `maskReputationRole` : jamais de snowflake complet.
- `buildReputationSpec` produit un `EmbedSpec` avec `v2Text` borne a 4 000 caracteres et embed de repli,
  sans jamais contenir l'identifiant de membre ni celui de role (verifie par test).

## Garde-fous

- Aucune commande slash racine ajoutee (435 / 223 / 23), aucune migration (25), aucun secret.
- Aucun des quatre fichiers coeurs n'est modifie.

## Non couvert par ce lot

La commande d'opt-in, la persistance des profils et la distribution reelle des roles (ajout et retrait)
restent a brancher dans un lot ulterieur.
