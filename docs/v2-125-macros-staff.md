# V2-125 - Macros staff reutilisables (0.7.0-B)

## But

Donner au staff un jeu de macros reutilisables pour les tickets et le support :
variables echappees, validation avant enregistrement, rendu texte et apercu Components V2 avec repli embed.

## Fichiers

- `apps/bot/src/staff-macros.ts` : module pur (aucune dependance Discord ni base).
- `apps/bot/src/v2125-staff-macros.test.ts` : 9 tests Vitest.

## Modele

- `StaffMacro` : `id`, `name`, `category` (ticket, support, moderation, accueil), `body`, `description`, `builtin`.
- Variables autorisees : `membre`, `staff`, `serveur`, `ticket`, `sujet`, `raison`, `date`, `modele` (syntaxe `{{nom}}`).
- Limites : nom 80 caracteres, corps 1800, rendu 1900, 12 variables au plus.

## Echappement

- `escapeMacroValue` : caracteres de controle retires, retours a la ligne ecrases, mentions `@everyone` / `@here` neutralisees par espace de largeur nulle, mentions `<@id>`, `<@&id>`, `<#id>` cassees, valeur bornee.
- `defuseStaffMacroMentions` est aussi applique au texte final : un modele qui contient lui-meme `@everyone` ne peut pas declencher de ping de masse.
- Une variable absente ou vide devient `[nom]` et reste listee dans `missing` ; une variable inconnue est signalee par la validation (`variable_inconnue:nom`).

## Validation

`validateStaffMacro(macro, { allowedVariables, existingIds })` renvoie `{ ok, errors, variables }` :
identifiant (a-z, 0-9, tirets, 2 a 32 caracteres), doublon d'identifiant, nom vide ou trop long, categorie inconnue, corps vide ou trop long, trop de variables, variable inconnue.

## Rendu et apercu

- `renderStaffMacro(macro, contexte, { maxChars })` renvoie `{ macroId, text, missing, used, truncated }`.
- `buildStaffMacroSpec(rendered, macro)` renvoie un `EmbedSpec` : `v2Text` borne a 4 000 caracteres, embed de repli avec identifiant, categorie, variables et manquantes.
- Envoi par `sendSpecWithV2Fallback` : payload strict `flags: IsComponentsV2` + `components`, sans `content` ni `embeds` ; refus 50035 -> repli embed.
- Quatre macros d'exemple : `accuse-reception`, `attente-information`, `escalade`, `fermeture`.

## Garde-fous

- Aucune commande slash racine ajoutee (435 / 223 / 23), aucune migration (25), aucun secret.
- Aucun des quatre fichiers coeurs n'est modifie.

## Non couvert par ce lot

La persistance des macros creees par le staff et leur bouton d'insertion dans le panneau config
restent a brancher dans un lot ulterieur.
