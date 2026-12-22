# V2-79 — Santé bornée des modules et pilotage

## Objectif
Ajouter un garde-fou de santé des modules sans nouvelle commande slash : le rapport est calculé côté runtime et exposé dans `/health` sous `moduleHealth`.

## Livré
- `apps/bot/src/module-health.ts` : `ModuleHealthMonitor` pur, sans base ni Discord, et fonction de fusion multi-bots.
- Compteurs par module : exécutions, erreurs totales, erreurs récentes sur fenêtre glissante, exécutions lentes, latence totale, moyenne, maximum et dernière latence.
- Bornes explicites : nombre maximal de modules suivis, nombre maximal d'échantillons d'erreurs par module, fenêtre glissante, latence maximale par échantillon et plafond des compteurs cumulés.
- Aucun message d'erreur brut, aucune pile d'appel et aucun secret dans le rapport : seuls des identifiants normalisés et des nombres bornés sont exposés.
- Branchement dans `ModuleManager` : suivi des commandes et événements, enregistrement des erreurs dans le disjoncteur existant et exposition de `healthReport()`.
- Agrégation dans `BotRunner.moduleHealthReport()` et exposition dans le payload `/health` sous `moduleHealth`.

## Non-régression
- Aucune nouvelle commande slash : compteurs **435 / 223 / 23** inchangés.
- Aucune nouvelle migration : **25 migrations** inchangées.
- Aucune réécriture globale de `bots.ts`, `http.ts`, `packs.ts` ou `packs3.ts` ; seules des additions ciblées sont faites.

## Tests
- `apps/bot/src/v279-sante-modules.test.ts` couvre la version publique 0.3.15, les compteurs slash inchangés, le bornage des latences et erreurs, le plafond de modules, la fusion multi-bots, la normalisation des identifiants et le branchement réel dans `ModuleManager` avec coupure après erreurs répétées.

## Écarts non testés
- Le rapport n'a pas été validé par une interaction Discord réelle ; il est couvert par Vitest et par le contrôle `/health` après déploiement Render.
