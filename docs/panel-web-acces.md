# Accès au panel web — n0mit GestionBot -Ext

## En local
Prérequis : Node.js 20+, PostgreSQL/Neon et jeton Discord du bot.

1. `npm install`
2. Renseigner les variables dans un fichier local non versionné (jamais dans le dépôt) : `DATABASE_URL`, `ADMIN_TOKEN`, `BOT_ENCRYPTION_KEY`, `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `HEALTH_PORT=3100`.
3. Lancer le manager/API du bot : `npm run dev` — il écoute sur `http://localhost:3100`.
4. Définir les variables du panel web : `MANAGER_URL=http://localhost:3100`, `MANAGER_API_KEY` (clé transmise en Bearer) et `MANAGER_ADMIN_KEYS_JSON` (tableau JSON d'empreintes uniquement, jamais de clés brutes).
5. Lancer le panel : `npm run dev --workspace @nomite/web`, puis ouvrir `http://localhost:3000`.

## Service Render dédié
Le service `nomite-bot` reste le bot Discord et l'API manager. Pour le panel Next.js, créer un second **Web Service** Render sur le même dépôt :

- Runtime : Node
- Build Command : `npm install && npm run build --workspace @nomite/web`
- Start Command : `npm run start --workspace @nomite/web` (le script respecte `PORT`)
- Health Check Path : `/api/health`
- Variables : `MANAGER_URL=https://nomite-bot-aeus.onrender.com`, `MANAGER_API_KEY`, `MANAGER_ADMIN_KEYS_JSON` (empreintes uniquement). Aucune clé ni aucun secret dans le dépôt.
