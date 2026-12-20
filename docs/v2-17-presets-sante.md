# V2-17 — presets de démarrage et résumé d'état serveur

## Presets d'automatisations

Le catalogue pur vit dans `packages/automations/src/presets.ts`.

- `AUTOMATION_PRESETS` : quatre automatisations immédiatement exécutables avec les actions existantes (`log`, `audit_log`), sans identifiant Discord obligatoire.
- `STARTUP_PRESETS` : packs `communaute`, `support` et `rp-scolaire`, qui sélectionnent des presets et listent des modules conseillés sans forcer leur activation.
- `seedAutomationPresets(db ou options)` : seed optionnel et idempotent dans `automation_definitions`. Les identifiants sont stables (`botId:guildId:preset:...`), une ligne existante n'est jamais réécrite, et une table vide ou indisponible retourne un rapport sans faire échouer le démarrage.

Activation optionnelle au démarrage :

```dotenv
AUTOMATIONS_SEED_PRESETS=1
# facultatif : communaute, support ou rp-scolaire ; vide = tous les presets
AUTOMATIONS_SEED_PRESET_PACK=
```

Aucun secret n'est impliqué et aucune migration Prisma nouvelle n'est nécessaire : le seed utilise la table `automation_definitions` existante. `school-rp` et les règles de licence/quota RP ne sont pas modifiés.

## Résumé d'état serveur / santé

`apps/bot/src/server-summary.ts` est un module pur qui transforme le payload `/health` en synthèse stable :

- statut (`ok`, `degraded`, `starting`) et libellé lisible ;
- serveurs, latence, uptime, version et révision ;
- modules actifs/coupés et automatisations chargées/échecs ;
- alertes courtes, avec masquage défensif des jetons dans les erreurs.

Le résumé est ajouté à la réponse `/health` sous `summary`, affiché dans la vue d'ensemble du panel intégré, et repris par les commandes existantes `ping` et `stats` (sans nouvelle commande, pour préserver le catalogue de 437 commandes).
