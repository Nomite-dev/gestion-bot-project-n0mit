# V2-72 — Intents privilégiés : alerte claire au journal et au panneau

Livraison ciblée sur le §3.5 du cahier des charges, sans nouvelle commande ni migration.

## Ce qui change

- `apps/bot/src/intent-notices.ts` : libellés, conséquences concrètes et ligne de journal par intent ; nouvelle synthèse pure `summarizePrivilegedIntents` (état, intents manquants, bots concernés, alertes lisibles).
- `apps/bot/src/index.ts` : le payload `/health` expose `intents`, calculé sur les bots réellement en ligne.
- `apps/bot/src/server-summary.ts` : le résumé partagé avec le panneau et les commandes reprend les intents manquants, ajoute une alerte `intents privilegies manquants : ...` et passe le libellé à « Opérationnel avec avertissements ». `ok` reste `true` : seules les fonctions concernées sont annoncées inactives.
- `apps/bot/src/bots.ts` : messages de journal explicites via `intentJournalWarning`, échecs de notification, de lecture et d’enregistrement journalisés au lieu d’être avalés, absence de propriétaire joignable signalée sans marquer l’état comme notifié. Le résumé santé des commandes porte aussi l’état des intents du bot courant.
- `apps/bot/src/http.ts` : type `HealthPayload` complété par `intents?: unknown`.
- `docs/discord-intents-justification.md` : où l’alerte apparaît et ce qui garantit qu’aucune erreur n’est masquée.

## Garanties

- Aucune nouvelle commande slash : compteurs inchangés 435 / 223 / 23.
- Aucune migration Prisma nécessaire.
- Version publique 0.3.8, entrée en tête du changelog.
- Tests Vitest dédiés dans `intent-notices.test.ts`, `server-summary.test.ts` et `v272-intents-panel.test.ts`.

## Limites connues

- La non-régression est couverte par Vitest et la CI ; la recette Discord réelle d’un intent révoqué côté portail reste à faire sur un serveur de test.
- Le panneau intégré réutilise le résumé `/health` : aucune refonte de `APP_JS` n’a été nécessaire.
