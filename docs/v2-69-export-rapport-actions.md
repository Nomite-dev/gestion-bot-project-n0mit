# V2-69 — export borné du rapport de modération et contrôle d’actions réelles

## Objectif

Ajouter un format d’export borné sur `/dossiers rapport` sans nouvelle commande slash, puis vérifier et documenter un sous-ensemble ciblé de commandes classées historiquement « action à vérifier » dans `docs/audit-commandes.md`.

## Export du rapport

- Option facultative `format` sur la sous-commande existante `/dossiers rapport` : `texte` (défaut), `compact` ou `csv`.
- Sortie toujours bornée à `1 800` caractères (`MODERATION_REPORT_MAX_CHARS`), sous la limite Discord de 2 000 caractères.
- `compact` : une ligne avec période, total, modérateurs actifs, répartition par type et top 10 des modérateurs (identifiants et totaux).
- `csv` : en-tête `moderateur,type,sanctions`, une ligne par couple modérateur/type, plafonnée à 10 modérateurs et 20 types par modérateur ; les cellules commençant par `=`, `+`, `-` ou `@` sont neutralisées par apostrophe et les séparateurs sont échappés.
- Aucun changement de requête : un seul `groupBy` à la demande, sans minuterie ni boucle de fond.
- Aucune nouvelle commande slash : `dossiers` reste le parent existant et le plan reste à 435 disponibles, 223 uniques et 23 ignorées.
- Module `sanctions` : version `1.4.0` ; changelog public `0.3.5` ; aucune migration Prisma.

## Commandes à action réelle — sous-ensemble vérifié

Le banc d’essai historique classait 37 commandes en « action à vérifier » (effet non détecté par le faux contexte). Sous-ensemble ciblé confirmé par lecture du handler et tests Vitest dédiés :

| Commande | Action réelle vérifiée | Permission portée |
|---|---|---|
| `lock` | `permissionOverwrites.edit` sur le salon courant, `SendMessages: false` | Gérer les salons |
| `unlock` | `permissionOverwrites.edit` sur le salon courant, `SendMessages: null` | Gérer les salons |
| `purge` | `bulkDelete` avec borne 1–100 et filtre inclus | Gérer les messages |
| `slowmode` | `setRateLimitPerUser` avec borne 0–21 600 secondes | Gérer les salons |
| `say` | `channel.send` du texte fourni | Gérer les messages |
| `unban` | `guild.bans.fetch` puis `guild.bans.remove` si banni | Bannir des membres |

Les 31 autres commandes « action à vérifier » restent à confirmer sur un serveur de test réel ; aucun effet Discord réel n’est exécuté en CI.

## Tests

- `modules/sanctions/src/v269-report-export.test.ts` : normalisation des formats, sortie compacte, CSV, filtre modérateur, neutralisation de formules, borne 1 800 caractères et plafond de modérateurs.
- `apps/bot/src/v269-actions-reelles.test.ts` : permissions, appels Discord simulés et bornes sur les six commandes ciblées.
- `apps/bot/src/v269-export-rapport-slash.test.ts` : stabilité du plan slash 435 / 223 / 23.
