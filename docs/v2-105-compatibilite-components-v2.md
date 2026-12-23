# V2-105 — Compatibilité discord.js ≥ 14.19.0 et préparation Components V2

Date : 2026-12-23. Périmètre : manifests du monorepo et socle de compatibilité dans `apps/bot/src`. Aucune nouvelle migration, aucune nouvelle commande slash, aucune vue migrée vers Components V2. Les fichiers cœurs `bots.ts`, `http.ts`, `packs.ts` et `packs3.ts` ne sont pas modifiés.

## 1. Versions vérifiées

- Métadonnées npm officielles au 2026-12-23 : dernière **discord.js 14.28.1** (publiée le 2026-11-03), Node requis ≥ 18.
- Plancher retenu : **`discord.js: ^14.19.0`**, déclaré dans les **21** `package.json` du monorepo qui dépendent de discord.js (bot, 18 modules, core et sdk). Les 21 déclaraient auparavant `^14.16.0`.
- Aucun lockfile n’est versionné : `npm install` en CI résout la dernière 14.x compatible, soit 14.28.1 au moment de cette PR. Le bump ne change donc pas la version installée en CI, il rend seulement le plancher explicite.
- `discord.js` réexporte `@discordjs/builders` : la version 14.19.0 dépend de `@discordjs/builders ^1.11.1`, la 14.28.1 de `^1.15.0`. Les classes `ContainerBuilder`, `TextDisplayBuilder`, `SectionBuilder`, `SeparatorBuilder`, `ThumbnailBuilder`, `MediaGalleryBuilder`, `MediaGalleryItemBuilder` et `FileBuilder` sont présentes dans les typings de 1.11.1 comme de 1.15.0. `LabelBuilder` et `FileUploadBuilder` n’arrivent qu’en 1.15 (14.28.x), ils ne sont pas requis par ce socle.

## 2. Audit des changements 14.17 → 14.28.1

- Le changelog officiel de 14.28.1 contient **29 sections de version** entre 14.17.0 et 14.28.1 : **0 marqueur BREAKING CHANGE** sur cette plage mineure v14.
- 14.17.0 : dépréciation de l’option de réponse `ephemeral` au profit des `MessageFlags`. Le dépôt conserve **25 occurrences `ephemeral:` dans 8 fichiers de production** de `apps/bot/src`, toujours acceptées en 14.28.1. Ce n’est pas bloquant pour le bump ; leur conversion fera l’objet d’une PR dédiée (hors fichiers cœurs non réécrits ici).
- 14.18.0 : retrait de `createComponent`, `createComponentBuilder` et d’exports internes de résolution de données. **0 usage** dans le dépôt.
- 14.19.0 : ajout de **Components v2 en v14** (builders, flag `MessageFlags.IsComponentsV2` = `1 << 15` = 32768).
- 14.21.0 : retrait de l’assignation interne du token sur `ClientUser` ; non utilisé directement par le dépôt.
- 14.22.0 : dépréciation de l’événement `ready` au profit de `clientReady`. Le dépôt utilise déjà **`Events.ClientReady`** dans `bots.ts` et `index.ts` ; **0 usage** de `Events.Ready`.
- 14.23.0 : dépréciations liées à la propriété de guilde (`setOwner`, options de guilde) ; **0 usage** de `setOwner`.
- 14.24 à 14.26 : ajouts de composants de modale (upload de fichier, radio, cases à cocher), sans retrait bloquant.
- 14.27 à 14.28.1 : corrections de références `clientReady` et ajouts additive (invites, types de fichiers).
- Hors périmètre : discord.js **v15** (pré-version) retire notamment `ClientEvents` et l’ancien événement ready. `ClientEvents` est importé comme type dans `packages/sdk/src/module.ts` mais reste présent en 14.28.1 ; ce point sera traité avant toute v15.

## 3. Types réels et socle de compatibilité

- Vérifié dans les typings 14.28.1 : `MessageCreateOptions.flags` accepte explicitement `MessageFlags.IsComponentsV2` ; `components` accepte un `JSONEncodable<APIMessageTopLevelComponent>` tel que `ContainerBuilder`.
- Nouveau module `apps/bot/src/components-v2-compat.ts`, non branché sur les vues :
  - `COMPONENTS_V2_MIN_DISCORD_JS = '14.19.0'`, `COMPONENTS_V2_FLAG = 1 << 15`, `COMPONENTS_V2_MAX_TEXT_LENGTH = 4000`.
  - `parseDiscordVersion` / `isDiscordVersionAtLeast` : comparaison semver locale sans dépendance.
  - `componentsV2Compatibility()` : sonde la version installée, le flag et la présence réelle des 8 constructeurs.
  - `buildComponentsV2TextContainer()` : Container type 17 avec un seul Text Display type 10, contenu non vide et ≤ 4000 caractères, couleur d’accent optionnelle bornée à 24 bits.
  - `buildComponentsV2TextPayload()` : renvoie uniquement `{ flags: IsComponentsV2, components: [container] }`, sans `content`, `embed`, `sticker` ni `poll` (interdits avec le flag).
- Limite de payload rappelée pour la future migration : le flag V2 ne peut pas être retiré après envoi ; Sections (1 à 3 Text Display + un accessoire), Separator, Action Row (jusqu’à 5 boutons ou 1 sélecteur) et 40 composants maximum.

## 4. Tests et invariants

- Tests dédiés : `apps/bot/src/v2105-components-v2-compat.test.ts` (6 tests) — plancher `^14.19.0` sur 21 manifests sans lockfile suivi, présence réelle des builders et du flag en 14.28.1, Container type 17 + payload typé `MessageCreateOptions`, composition Section/Separator/ActionRow/Button, absence d’API retirée et de bloc V2 dans les vues existantes, invariants slash et migrations.
- Invariants conservés : **25 migrations**, slash **435 / 223 / 23**, **12 émojis** Lucide et synchronisation idempotente (12 créés puis 0 créé / 12 existants).
- Aucun secret, aucune vue modifiée, aucun changement de version applicative.
