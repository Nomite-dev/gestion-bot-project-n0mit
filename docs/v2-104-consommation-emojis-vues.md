# V2-104 — Consommation des émojis d’application dans les vues clés

> Mise à jour V2-105 (23/12/2026) : le plancher déclaré est relevé à `discord.js: ^14.19.0` sans migration de vue ; la section 3 ci-dessous conserve le constat historique V2-104.

Date : 2026-12-23. Périmètre : `apps/bot`. Aucune nouvelle migration, aucune nouvelle commande slash, aucun changement de version applicative. Les fichiers cœurs `bots.ts`, `http.ts`, `packs.ts` et `packs3.ts` ne sont pas modifiés.

## 1. Chaîne de résolution

- `apps/bot/src/app-emoji-registry.ts` : état partagé, sans dépendance, borné à 25 entrées. `publishAppEmojiEntries()` n’accepte qu’une mention personnalisée valide (`<:nom:id>`, id numérique) comme source `custom` ; toute autre entrée retombe en `unicode`. `resetActiveAppEmojis()` vide l’état (tests).
- `apps/bot/src/app-emojis.ts` : `syncApplicationEmojis()` publie désormais ses entrées résolues dans ce registre après chaque passage (succès, repli partiel, désactivé, indisponible, manifeste invalide). La publication est protégée par `try/catch` et ne peut jamais faire échouer la synchronisation ni le boot. Les appelants existants (`bots.ts`, `index.ts`) restent inchangés.
- `apps/bot/src/app-emoji-views.ts` : helper de vue.
  - `appEmoji(key, fallback)` renvoie la mention `<:nom:id>` si un émoji personnalisé est actif pour cette clé/domaine/nom, sinon exactement le repli Unicode fourni par la vue.
  - `appEmojiPrefix(key)` renvoie `<:nom:id> ` uniquement si un émoji personnalisé est actif, et une chaîne vide en repli : les textes existants restent donc strictement identiques hors synchronisation.
  - `appEmojiId(key)` expose l’identifiant numérique (ou `null`), `appEmojiForCategory(category, fallback)` mappe une catégorie d’aide vers son domaine via `resolveEmbedDomain`.
- Repli systématique : aucune synchronisation, mode dégradé `APP_EMOJIS_SYNC=off`, API absente, 429 ou manifeste invalide ⇒ toutes les vues réaffichent leurs pictogrammes Unicode d’origine.

## 2. Vues branchées

| Vue | Fichier | Emplacement | Repli |
|---|---|---|---|
| Aide `?help` / `/aide` | `help.ts` | titre « Centre d’aide » (`general`), icônes de catégories et de sous-familles, entrées du menu (`outils`, `administration`), titres de rubrique, « Autres commandes », recherche | Emojis Unicode existants ; Tirages est rattaché au domaine `jeux` par `resolveEmbedDomain` (nomite_jeux une fois synchronisé, repli 🎉 sinon) |
| Panneau extensions | `extensions-panel.ts` | titre du panneau (`administration`), notifications activer/désactiver/invalide/indisponible (`administration` / `moderation`) | ✅ ⏸️ ⚠️ ⏳ 🧩 inchangés |
| Statut API du bot | `bot-api-status.ts` | en-tête (`administration`), lignes IA BYOK et derniers tests IA (`outils`), Blacklist et dernier test Blacklist (`moderation`), ligne Extensions (`administration`) | Aucun pictogramme ajouté (préfixe vide) : textes identiques |
| Confirmations et échecs d’action | `action-feedback.ts` | `successEmbed` préfixe `general`, `failureEmbed` préfixe `moderation` | Titres strictement inchangés (préfixe vide) |

## 3. Contrainte discord.js actuelle (sans bump)

- Vérifié dans `apps/bot/package.json` : la dépendance déclarée est **`discord.js: ^14.16.0`** (plage, pas de version exacte).
- Aucun lockfile n’est versionné (`package-lock.json`, `npm-shrinkwrap.json`, `pnpm-lock.yaml`, `yarn.lock` absents) : `npm install` en CI résout la dernière 14.x publiée au moment du build, sans garantie de reproductibilité.
- `ApplicationEmojiManager` / `ClientApplication.emojis` sont disponibles depuis 14.16.0 : le socle V2-103 et le helper V2-104 sont couverts par la plage déclarée.
- Les builders **Components V2** (`ContainerBuilder`, `SectionBuilder`, `TextDisplayBuilder`, `MessageFlags.IsComponentsV2`) exigent **discord.js ≥ 14.19.0**. La plage `^14.16.0` ne garantit pas ce plancher : aucun bump n’est fait dans cette PR. La PR suivante dédiée aux composants V2 devra relever le plancher à `^14.19.0` (et idéalement verrouiller un lockfile) avant toute migration de vue.
- Aucun bloc Components V2 n’est introduit ici : les vues restent en components V1 + embeds.

## 4. Tests et invariants

- Tests dédiés : `apps/bot/test/v2104-consommation-emojis-vues.test.ts` (résolution ID/mention, repli Unicode, mode dégradé, `?help` sans blocs V2, panneaux extensions/API, confirmations, contrainte `^14.16.0` sans bump, slash 435 / 223 / 23, 25 migrations).
- Aucun secret, aucune image, aucun jeton journalisé ou stocké dans le registre de vue.
