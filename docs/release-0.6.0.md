# Release 0.6.0 - supervision, presets et audit

Date : 2026-12-23. Successeur de la 0.5.0 (vague Components V2).

## Contenu

### V2-119 - Centre de sante et incidents (apps/web)

- Vue lecture seule `/sante` alimentee par la route `/api/manager/health-center`, elle-meme adossee a `/health` et a l historique `nomite_build_log`.
- Seuils de latence : 250 ms (bon), 800 ms (a surveiller au-dela).
- Cold start : demarrage considere froid tant que l uptime est inferieur a 120 s.
- Invariants affiches : 435 commandes disponibles, 223 uniques, 23 ignorees, 228 groupees, 0 doublon, 25 migrations, 12 emojis Lucide.
- Incidents deduits de la sante des modules, de la latence et des deploiements recents.
- Masquage strict : tout jeton, courriel ou identifiant sensible est filtre avant affichage.

### V2-120 - Presets de configuration en dry-run

- Trois profils : `communaute-vivante`, `staff-support`, `asso-academique`.
- `planConfigPresetDryRun` calcule les operations a appliquer sans jamais dupliquer un element deja actif.
- Previsualisation Components V2 (conteneur type 17 et texte type 10) bornee a 4000 caracteres, avec repli embed via `sendSpecWithV2Fallback`.
- Aucune commande slash ajoutee, aucun des quatre fichiers coeurs modifie.

### V2-121 - Exports d audit masques et digests staff

- `buildAuditExport` produit un jeu d entrees pseudonymisees (moderation, tickets, passation) ; le sel est fourni par l appelant et n est jamais stocke dans le depot.
- Serialisation CSV a en-tete fixe et JSON a structure stable.
- Nettoyage des mentions, courriels, identifiants numeriques et jetons avant export.
- `buildStaffDigest` agrege sur une fenetre de 6 h, 5 entrees maximum, deduplique et rejette les evenements deja couverts ; vue Components V2 bornee a 4000 caracteres avec repli embed.

## Invariants verifies

- 4 fichiers coeurs intacts : `bots.ts`, `http.ts`, `packs.ts`, `packs3.ts`.
- 435 commandes disponibles / 223 uniques / 23 ignorees, 228 groupees, 0 doublon.
- Garde `ephemeral:` : 223 occurrences pour 26 exemptions.
- 25 migrations, aucune ajoutee dans cette release.
- 12 emojis Lucide synchronises de facon idempotente.
- Aucune commande slash racine ajoutee.

## Ecarts connus

- Le rendu visuel Discord des nouvelles vues n a pas ete valide dans un client reel : seuls les payloads sont couverts par les tests.
- Le repli embed sur erreur 50035 est teste au niveau du payload, pas contre l API Discord.
- Le cold start affiche dans la vue n a pas ete observe sur un demarrage reel pendant la recette.
