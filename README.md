# Nomite — bot de gestion modulaire (phase 1)

## Démarrage local
1. `cp .env.example .env` puis remplir `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `DATABASE_URL` (et `DEV_GUILD_ID` pour les tests).
2. `npm install`
3. `npm run db:migrate -- --name init` (crée la migration initiale et la base)
4. `npm test` puis `npm run dev`
5. Vérification : `GET http://localhost:3000/health`

## Docker
`docker compose up --build` (après avoir créé la migration initiale à l'étape 3, qui est commitée dans `packages/database/prisma/migrations`).

## Écrire un module
Copier `modules/ping`, changer l'id et les commandes. Le noyau le découvre au démarrage.
