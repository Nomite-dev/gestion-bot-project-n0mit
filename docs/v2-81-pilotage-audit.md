# V2-81 — Pilotage unifié et auditabilité des actions client

Date : 2026-12-22. Version publique : **0.3.17**. Aucune nouvelle commande slash (435 / 223 / 23), aucune migration ajoutee : 25 migrations inchangees.

## Objectif

Consolider un contrat unique de pilotage et d'audit, exploitable par le panneau web et les commandes d'administration, sans réécrire les fichiers volumineux et sans nouvelle migration.

## Livré

- `packages/core/src/pilotage-audit.ts` : contrat pur partagé bot/web.
  - agrégation bornée de `moduleHealth`, `cacheHealth` et du statut de configuration par module (`configured`, `partial`, `unconfigured`, `disabled`, `unknown`) ;
  - bornes strictes : 64 modules, 10 caches, 8 alertes, 160 caractères par texte, 200 entrées d'audit et 50 entrées lues ;
  - masquage récursif des secrets dans les identifiants, textes, alertes et métadonnées d'audit ;
  - rôles et permissions : `owner`, `admin`, `moderator`, `viewer`, `anonymous`, avec contrôle par scope pour les clés manager ;
  - repli dégradé sans exception si une source est absente, mal formée ou lève une erreur.
- `PilotageAuditTrail` : journal mémoire borné des actions client privilégiées (commande, acteur, serveur, résultat), sans contenu de message ni secret.
- `apps/bot/src/index.ts` et `http.ts` : exposition du rapport sous `pilotage` dans `/health` (masqué à nouveau par `redactSecrets`), et lecture protégée `GET /api/pilotage/audit` (admin requis, limite 1-50).
- `apps/bot/src/bots.ts` : traçage central des commandes client d'administration, modération et owner, succès ou refus, avec copie dans `audit_logs` sans nouvelle table.
- `apps/bot/src/server-summary.ts` : synthèse `Pilotage` exposée aux commandes d'administration et au panneau.
- `apps/web/src/lib/manager-client.ts` et `apps/web/src/lib/pilotage-audit.ts` : champs conservés et vue panneau avec validation rôles/permissions et repli.

## Tests

- `apps/bot/src/v281-pilotage-audit.test.ts` : agrégation, bornage, masquage des secrets, rôles/permissions, clés révocables, repli en erreur, branchement /health et compteurs inchangés.
- `apps/web/src/lib/pilotage-audit.test.ts` : vue panneau autorisée, refus par rôle, repli sur état absent ou mal formé.

## Vérification

- **Vérifié** : tests Vitest et CI, aucun secret dans les sorties, 25 migrations inchangées, compteurs slash 435 / 223 / 23 inchangés.
- **Partiel** : la lecture `/api/pilotage/audit` dépend de la disponibilité de la base pour la partie persistée ; le journal mémoire reste disponible en repli.
- **Non testé** : parcours navigateur complet du panneau web et interaction Discord réelle sur un serveur de recette.
