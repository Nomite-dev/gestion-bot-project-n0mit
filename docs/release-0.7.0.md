# Release 0.7.0 - Nouvelles fonctions bot (V2-124 a V2-128)

Date : 2026-12-23. Version applicative : `0.7.0`.

## Contenu

| Lot | Sujet | Module | Tests |
|---|---|---|---|
| V2-124 | Regles d'automatisation conditionnelles (dry-run, apercu V2) | `apps/bot/src/automation-rules.ts` | `v2124-automation-rules.test.ts` |
| V2-125 | Macros staff reutilisables (tickets, support) | `apps/bot/src/staff-macros.ts` | `v2125-staff-macros.test.ts` |
| V2-126 | Planificateur d'annonces et de rappels dedupliques | `apps/bot/src/announcement-planner.ts` | `v2126-announcement-planner.test.ts` |
| V2-127 | Reputation membre opt-in et recompenses boutique dynamiques | `apps/bot/src/member-reputation.ts` | `v2127-member-reputation.test.ts` |
| V2-128 | Autodiagnostic interactif par module | `apps/bot/src/module-selfcheck.ts` | `v2128-module-selfcheck.test.ts` |

## Garanties communes

- Les cinq modules sont des moteurs purs : aucune dependance Discord, aucune base, aucun acces reseau.
- Chaque vue passe par `sendSpecWithV2Fallback` : texte Components V2 tronque a 4 000 caracteres,
  payload strict `flags: IsComponentsV2` + `components`, sans `content` ni `embeds`, repli embed sur refus 50035.
- Masquage strict : jetons, liens de base, identifiants NT-, cles API dans V2-124 ; mentions de masse dans V2-124, V2-125 et V2-126 ; identifiants de membre et de role dans V2-127.
- Aucune commande slash racine ajoutee : 435 / 223 / 23 (228 sous-commandes groupees, 0 doublon).
- Aucune migration : 25 inchangees. 12 emojis Lucide, synchronisation idempotente.
- Les quatre fichiers coeurs (bots.ts, http.ts, packs.ts, packs3.ts) restent intacts.

## Limites assumees

- Les moteurs ne sont pas encore branches dans une commande ni dans le menu config : aucun envoi reel n'est declenche par ces lots.
- Rendu visuel reel dans le client Discord, repli 50035 en conditions de production et cold start du palier gratuit ne sont pas verifiables hors production.
