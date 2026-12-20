# V2-13 — Panel admin apps/web : vue de pilotage

## Livré
- Nouvelle vue de pilotage dans `apps/web/src/app/page.tsx` (panel v1.1.0) :
  - **licences / suspensions** : tableau des bots avec plan, état, licence masquée, état évalué (ACTIVE, SUSPENDED, REVOKED, EXPIRED, GRACE_PERIOD, VALIDATION_UNAVAILABLE), motif et échéance ;
  - **modules** : état réel exposé par `/api/manager/health` (id, version, cut, erreurs) avec repli référentiel signalé ;
  - **automatisations** : la réponse `{ ok, automations }` de `/api/automations` est désormais déballée et affichée (actif, définitions chargées, compteurs, dernier événement, journal) ;
  - **audit masqué** : les réponses de `/api/manager/actions` sont masquées côté serveur (`maskSecrets`) puis côté page avant affichage.
- Nouvelle route Next `GET /api/manager/state` : lit `/api/state` côté serveur avec `x-admin-token`, renvoie uniquement une vue assainie (`buildPilotageState`). Erreurs : 503 `panel_non_configure`, 429 `rate_limited`, 502 si le bot répond en erreur. Aucun jeton ni clé de licence en clair dans la réponse.
- Micro-branchement `apps/bot/src/http.ts` : `/api/state` ajoute `licenceStatus`, `licenceState` (évalué via `evaluateLicence`), dates de validité/grâce/révocation et motif. Aucune migration Prisma, aucune réécriture du fichier.
- Helpers testés : `apps/web/src/lib/pilotage.ts` et `manager-state-client.ts`. Les clés de licence sont masquées sous la forme `••••1234`.

## Vérification
- **Vérifié en CI** : typecheck, Vitest, build production `@nomite/web`, migrations et démarrage à blanc (voir résultat de la PR).
- **Partiel** : l’affichage réel dépend de `MANAGER_URL`, `MANAGER_API_KEY` et `MANAGER_ADMIN_KEYS_JSON` dans le service Next ; sans eux les routes répondent 503 `panel_non_configure`.
- **Non testé** : parcours navigateur E2E ; déploiement du panel Next sur Render (seul `nomite-bot` existe) ; application persistante d’une suspension de licence depuis les actions admin du panel (le store `/api/manager/actions` reste en mémoire et `licence.suspend` n’écrit pas dans la base du bot).

## Limites connues
- `automation_definitions` reste vide par défaut : la vue affiche 0 définition chargée.
- Les actions `licence.suspend` / `licence.resume` du panneau sont auditées et masquées, mais ne modifient pas encore `licenceStatus` côté bot.
