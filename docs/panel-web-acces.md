# Accès au panel web — n0mit GestionBot -Ext

## En local
Prérequis : Node.js 20+, PostgreSQL/Neon et jeton Discord du bot.

1. `npm install`
2. Renseigner les variables dans un fichier local non versionné (jamais dans le dépôt) : `DATABASE_URL`, `ADMIN_TOKEN`, `BOT_ENCRYPTION_KEY`, `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `HEALTH_PORT=3100`.
3. Lancer le manager/API du bot : `npm run dev` — il écoute sur `http://localhost:3100`.
4. Définir les variables du panel web : `MANAGER_URL=http://localhost:3100`, `MANAGER_API_KEY` (clé transmise en Bearer) et `MANAGER_ADMIN_KEYS_JSON` (tableau JSON d'empreintes uniquement, jamais de clés brutes).
5. Lancer le panel : `npm run dev --workspace @nomite/web`, puis ouvrir `http://localhost:3000`.

## Service Render dédié
Le service `nomite-bot` reste le bot Discord et l'API manager. Le blueprint `render.yaml` déclare désormais le second service `nomite-web` (runtime Node, plan free, health check `/api/health`, build et start limités au workspace `@nomite/web`). Il ne contient aucun secret : `MANAGER_API_KEY` et `MANAGER_ADMIN_KEYS_JSON` sont à renseigner dans Render (`sync: false`).

Pour le créer manuellement ou vérifier le blueprint :

- Runtime : Node
- Build Command : `npm install && npm run build --workspace @nomite/web`
- Start Command : `npm run start --workspace @nomite/web` (le script respecte `PORT`)
- Health Check Path : `/api/health`
- Variables : `MANAGER_URL=https://nomite-bot-aeus.onrender.com`, `MANAGER_API_KEY`, `MANAGER_ADMIN_KEYS_JSON` (empreintes uniquement). Aucune clé ni aucun secret dans le dépôt.


## Vérification locale du panel
- `npm run build --workspace @nomite/web` doit réussir sans variable secrète en clair ; la CI fournit des valeurs factices uniquement pour ce build.
- `GET /api/health` expose `ready:true` seulement quand `MANAGER_URL`, `MANAGER_API_KEY` et `MANAGER_ADMIN_KEYS_JSON` sont valides ; il ne renvoie jamais leurs valeurs.
- L’écran « Extensions par serveur » liste les statuts, le quota Free/Premium, l’essai unique de 7 jours, l’activation/désactivation, l’isolement et l’état `provider_error`. Les actions exigent une clé owner/manager avec le scope `extensions.manage`.
