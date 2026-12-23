# V2-103 — Socle d'émojis d'application et audit des composants V2

> Mise à jour V2-105 (23/12/2026) : le plancher déclaré est relevé à `discord.js: ^14.19.0` dans les 21 manifests du monorepo ; le constat ci-dessous reste l’audit historique V2-103.

Date : 2026-12-23. Périmètre : `apps/bot`. Aucune nouvelle migration, aucune nouvelle commande slash, aucun changement de version applicative.

## 1. Jeu d'icônes et licence

- Source : **Lucide** (https://lucide.dev), dépôt `lucide-icons/lucide`.
- Licence vérifiée : **ISC** pour Lucide ; les pictogrammes dérivés de Feather restent sous **MIT** (voir `LICENSE-lucide.txt` copié à côté des assets).
- 12 icônes monochromes blanches sur fond transparent, converties en **PNG 128×128** (≤ 256 Kio, format accepté pour un émoji Discord), alignées sur les 12 domaines de `EMBED_CHARTER`.
- Manifeste : `apps/bot/assets/app-emojis/manifest.json` (`schemaVersion: 1`), avec clé, domaine, nom Discord préfixé `nomite_`, repli Unicode, fichier PNG, source Lucide et licence.
- Assets : `apps/bot/assets/app-emojis/nomite-*.png` et `LICENSE-lucide.txt`.

| Domaine | Emoji | Repli Unicode | Icône Lucide |
|---|---|---|---|
| general | `nomite_general` | 📘 | book-open |
| administration | `nomite_administration` | ⚙️ | settings |
| moderation | `nomite_moderation` | 🛡️ | shield |
| membres | `nomite_membres` | 👥 | users |
| serveur | `nomite_serveur` | 🏠 | server |
| accueil | `nomite_accueil` | 👋 | hand |
| automod | `nomite_automod` | 🤖 | bot |
| tickets | `nomite_tickets` | 🎫 | ticket |
| jeux | `nomite_jeux` | 🎲 | gamepad-2 |
| activite | `nomite_activite` | 📊 | chart-column |
| outils | `nomite_outils` | 🧰 | wrench |
| owner | `nomite_owner` | 🔑 | key-round |

## 2. Synchroniseur idempotent

- Module : `apps/bot/src/app-emojis.ts` ; branchement non bloquant dans `BotRunner` (bots gérés) et dans le `ClientReady` du bot global, via `void syncApplicationEmojis(...).catch(() => {})`.
- **Borné par défaut** : manifeste limité à 25 entrées (12 ici), une seule lecture `application.emojis.fetch()`, création séquentielle des seuls noms absents, timeout 6 s par appel. Désactivation explicite possible par `APP_EMOJIS_SYNC=off` (ou `0`, `false`, `non`).
- **Idempotence** : un émoji déjà présent portant le même nom n'est jamais recréé ni modifié.
- **Repli Unicode** : si l'API application emojis est absente, si le manifeste est invalide, si l'appel échoue, dépasse le délai ou renvoie 429/rate-limit, le résolveur renvoie le pictogramme Unicode du manifeste. En cas de rate-limit pendant les créations, les entrées restantes ne sont pas tentées et basculent aussi en Unicode.
- **Secrets** : aucune image ni aucun jeton n'est journalisé ; les erreurs sont tronquées et expurgées par `sanitizeAppEmojiError`. Seuls des compteurs (créés, existants, total, repli) sont exposés dans les logs.

## 3. Compatibilité réelle des composants V2 dans `apps/bot`

### Versions

- `apps/bot/package.json` déclare **`discord.js: ^14.16.0`** ; aucun lockfile n'est versionné, donc l'installation résout la dernière 14.x compatible.
- `ApplicationEmojiManager` et `ClientApplication.emojis` existent depuis **discord.js 14.16.0** : le socle d'émojis est couvert par la plage déclarée.
- Les builders **Components V2** (`ContainerBuilder`, `SectionBuilder`, `TextDisplayBuilder`, `MessageFlags.IsComponentsV2`, etc.) sont arrivés dans **discord.js 14.19.0**. La plage `^14.16.0` ne garantit donc pas ce minimum : avant migration des vues, relever le plancher à `^14.19.0` (ou verrouiller une version ≥ 14.19).

### État du code au 2026-12-23

- Composants réellement utilisés : `ActionRowBuilder`, `ButtonBuilder`, `StringSelectMenuBuilder`, `UserSelectMenuBuilder`, `ChannelSelectMenuBuilder`, `ModalBuilder`, `TextInputBuilder`, `EmbedBuilder`.
- `MessageFlags` n'est utilisé que pour `MessageFlags.Ephemeral` dans `bots.ts`.
- Recherche code : **0 occurrence** de `IsComponentsV2`, `ContainerBuilder`, `SectionBuilder`, `TextDisplayBuilder`, `ThumbnailBuilder`, `MediaGalleryBuilder`, `SeparatorBuilder` dans `apps/bot/src`.
- Les panneaux actuels sont donc en **components V1 + embeds**. La migration V2 ne doit pas être mélangée à ce socle.

### Contraintes de payload à respecter avant migration

- **Message classique actuel** : `content` ≤ 2000 caractères ; ≤ 10 embeds ; titre ≤ 256, description ≤ 4096, ≤ 25 fields, nom de field ≤ 256, valeur ≤ 1024, footer ≤ 2048. Une Action Row contient ≤ 5 boutons ou 1 sélecteur ; ≤ 25 options ; `custom_id` unique et ≤ 100 caractères.
- **Modales actuelles** : titre ≤ 45, 1 à 5 lignes ; `TextInput` label ≤ 45, `custom_id` ≤ 100. L'usage `ActionRow + TextInput` est déprécié par Discord au profit de `Label` : à intégrer à la migration, sans casser les modales existantes.
- **Components V2** : nécessite `MessageFlags.IsComponentsV2` (`1 << 15`). Ce flag est incompatible avec `content`, `embeds`, `stickers` et `poll` ; le texte passe par `TextDisplay`, les pièces jointes doivent être exposées via `File`/`MediaGallery`. Le flag ne peut pas être retiré après envoi.
- **Limites V2** : ≤ 40 composants au total (enfants et accessoires inclus), ≤ 4000 caractères cumulés dans les Text Display, Section avec 1–3 Text Display + 1 accessoire, container avec enfants autorisés (Action Row, Section, Text Display, Media Gallery, File, Separator).
- **Émojis** : `setEmoji` accepte Unicode ou une chaîne personnalisée `<:nom:id>` ; un émoji d'application appartient au bot et se résout via l'ID fourni par la synchronisation. Limites Discord : 2000 émojis par application, fichier ≤ 256 Kio, image recommandée 128×128.

## 4. Garde-fous et tests

- Tests dédiés : `apps/bot/test/v2103-app-emojis.test.ts` (manifeste, licences, PNG 128×128, résolution clé/nom/domaine, repli Unicode, opt-out, idempotence sur deux passages, API absente, 429/rate-limit, redaction des secrets, manifeste invalide, invariants slash et migrations).
- Invariants conservés : **25 migrations**, slash **435 / 223 / 23**, aucun secret dans le dépôt, aucun changement fonctionnel des vues Discord.
