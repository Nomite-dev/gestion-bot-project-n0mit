# V2-52 — Panel manager web des extensions

## Écran « Extensions par serveur »
L’écran de `apps/web/src/app/page.tsx` consomme l’API bot existante `GET/POST /api/bots/:botId/guilds/:guildId/extensions` via le proxy serveur `/api/manager/extensions`.

- **Liste et statuts** : nom, identifiant, description, statut de registre traduit (Installée, Disponible, Bientôt disponible, Invalide), badges gratuite / hors quota.
- **Quota** : plan Free/Premium, limite, utilisé, restant et état d’application ; un essai est proposé uniquement si le quota le permet.
- **Essai** : essai unique de 7 jours par extension et serveur ; affichage de la date d’expiration ou « déjà utilisé » / « quota atteint ».
- **Activation** : bouton Activer / Désactiver / Réactiver pour une extension installée.
- **Isolation** : bouton Isoler et affichage de la santé fournisseur ; l’état `provider_error` est signalé, avec le drapeau `isolated`, les compteurs d’appels/échecs et la dernière erreur déjà masquée par le bot.
- **Contrôle owner/manager** : la clé admin n’est jamais renvoyée au navigateur ; le serveur exige le scope `extensions.manage`. Un refus 401/403 est explicite. Les actions réussies sont auditées et tracées, les refus métier du bot (400/403/409, dont le quota) sont propagés avec leur message masqué.

## Déploiement
`render.yaml` déclare le service `nomite-web` (Node, plan free, health check `/api/health`, build/start du workspace `@nomite/web`). Les secrets restent hors dépôt : `MANAGER_API_KEY` et `MANAGER_ADMIN_KEYS_JSON` sont marqués `sync: false` et à saisir dans Render. La variable non secrète `MANAGER_URL` pointe vers `https://nomite-bot-aeus.onrender.com`.

## Tests
- `apps/web/src/lib/manager-extensions.test.ts` : normalisation, quota Premium/Free, essai bloqué par quota, `provider_error` isolé, réponse invalide.
- `apps/web/src/app/api/manager/extensions/route.test.ts` : 401/403, GET sans fuite, actions activer/désactiver/isoler/essai auditées, propagation 409, masquage `vhp_`, 503 de configuration.
- `apps/web/src/lib/deployment-config.test.ts` : présence du service Render `nomite-web`, absence de secret en clair, scripts build/start.
