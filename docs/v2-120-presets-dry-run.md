# V2-120 — Presets de configuration en dry-run (0.6.0-B)

## Constat

Le catalogue `packages/automations/src/presets.ts` propose des automatisations isolées, mais
aucun profil complet n'existe pour installer un serveur cohérent : modules, automatisations et
salons restent à composer à la main. Rien ne permet non plus de voir le résultat avant de
l'appliquer.

## Livré

| Élément | Rôle |
|---|---|
| `packages/automations/src/config-presets.ts` | Trois profils, plan de dry-run, prévisualisation bornée à 4 000 caractères |
| `packages/automations/src/config-presets.test.ts` | 7 tests : profils, absence d'effet de bord, doublons, preset inconnu, troncature |
| `apps/bot/src/config-presets-preview.ts` | Embed de repli et payload Components V2 via les helpers existants |
| `apps/bot/src/v2120-config-presets-preview.test.ts` | 6 tests : structure V2 stricte, repli sans texte V2, preset inconnu |

## Profils

| Id | Public | Modules | Automatisations |
|---|---|---|---|
| `communaute-vivante` | communauté | moderation, welcome, logs, automod, giveaways, suggestions | accueil membre, rôle attribué |
| `staff-support` | staff | tickets, moderation, logs, automod, antiraid | ticket ouvert, demande d'aide |
| `asso-academique` | association | welcome, roles, logs, suggestions, polls | accueil membre, demande d'aide |

## Règles

- **Dry-run strict** : `planConfigPresetDryRun` ne reçoit que des listes déjà chargées et ne
  renvoie qu'un plan ; aucune écriture, aucun accès base dans le paquet.
- **Idempotence** : un module, une automatisation ou un salon déjà présent n'est jamais
  dupliqué, il produit un avertissement `deja_actif` ou `deja_present`.
- **Preset inconnu** : plan bloqué, aucune modification, avertissement `preset_inconnu`.
- **Components V2** : le texte de prévisualisation passe par `buildSpecV2Payload`
  (troncature 4 000 caractères, `flags: IsComponentsV2`, ni `content` ni `embeds`) ;
  l'embed de repli reste construit à côté pour `sendSpecWithV2Fallback`.

## Périmètre non modifié

- Aucune commande slash : compteurs **435 / 223 / 23** inchangés.
- Aucune migration : **25**.
- `bots.ts`, `http.ts`, `packs.ts`, `packs3.ts` intacts.
- Aucun secret, aucun jeton.

## Non couvert

- Aucun branchement à une commande ou à un bouton : la prévisualisation est prête à être
  appelée, mais aucune surface Discord ne l'expose encore.
- Rendu visuel réel du conteneur V2 non inspecté dans le client.
