# Export et hébergement hors Render — n0mit GestionBot -Ext

Guide court pour sortir de Render sans changer le code. Aucun secret dans le dépôt : toutes les valeurs vont dans l’hébergeur ou un fichier d’environnement local non versionné.

## 1. Récupérer le code et les données
1. Exporter le dépôt `Nomite-dev/gestion-bot-project-n0mit` (archive GitHub du commit validé, sans `.env`, `node_modules` ni `.next`).
2. Sauvegarder PostgreSQL : `pg_dump "$DATABASE_URL" --format=custom --file=nomite-export.dump` (stockage chiffré, hors dépôt).
3. Restaurer sur la nouvelle base : `pg_restore --no-owner --dbname="$NEW_DATABASE_URL" nomite-export.dump`, puis `npm run db:deploy`.

## 2. Variables d’environnement (jamais de valeurs dans Git)
| Service | Variables |
| --- | --- |
| Bot / API | `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `DEV_GUILD_ID` (optionnel), `DATABASE_URL`, `MODULES_DIR=./modules`, `HEALTH_PORT` ou `PORT`, `LOG_LEVEL`, `ADMIN_TOKEN`, `BOT_ENCRYPTION_KEY`, `VH_PARTNER_KEY` (optionnel, opt-in), `VH_PARTNER_API_URL` (optionnel) |
| Panel Next | `MANAGER_URL`, `MANAGER_API_KEY`, `MANAGER_ADMIN_KEYS_JSON` (empreintes uniquement) |

Reporter les valeurs depuis le tableau de bord Render vers l’hébergeur cible ou un `.env` local ignoré par Git. `ADMIN_TOKEN` et `BOT_ENCRYPTION_KEY` : 16 caractères minimum, aléatoires.

Masquage strict (V2-36) : ne jamais recopier `VH_PARTNER_KEY` dans un rapport, une commande ou un journal. Les erreurs du runtime et du panneau affichent au mieux `vhp_••••••••` ; la journalisation et la sanitisation HTTP remplacent toute clé `vhp_…` par `[REDACTED]` et tout en-tête par `Bearer [masqué]` ou `Bearer [REDACTED]`.

## 3. Docker (VPS, Proxmox, machine dédiée)
- Image bot/API fournie par `docker/Dockerfile` :
  `docker build -f docker/Dockerfile -t nomite-bot .`
  `docker run -d --name nomite-bot --restart unless-stopped --env-file /etc/nomite/bot.env -p 3000:3000 nomite-bot`
- Le conteneur applique `npm run db:deploy` puis `npm start` ; health check `GET /health`.
- Panel Next : même dépôt avec Node 20, `npm install --no-audit --no-fund && npm run build --workspace @nomite/web`, puis `npm run start --workspace @nomite/web` ; health check `GET /api/health`. Placer un reverse proxy HTTPS devant (Caddy/Nginx).
- Mettre `MANAGER_URL` à l’URL interne du bot et laisser `MANAGER_API_KEY` côté serveur Next uniquement.

## 4. Pterodactyl
Pterodactyl ne construit pas le `Dockerfile` du dépôt : utiliser une egg **Node.js 20 générique** (ou une egg personnalisée avec Node 20) et deux serveurs séparés.

**Serveur bot / API**
1. Créer un serveur, allouer le port 3000, choisir l’egg Node.js 20.
2. Téléverser l’archive du dépôt dans `/home/container`, puis `npm install --no-audit --no-fund`.
3. Variables : renseigner celles du tableau ci-dessus dans les variables de démarrage de l’egg ou dans `/home/container/.env` (non versionné).
4. Commande de démarrage : `bash -c "npm install --no-audit --no-fund && npm run db:generate && npm run db:deploy && npm start"`.
5. Vérifier `https://<domaine-ou-ip>:<port>/health` (`ok:true`). `DATABASE_URL` doit pointer vers une base PostgreSQL accessible depuis le conteneur (Neon ou PostgreSQL externe).

**Serveur panel Next**
1. Créer un second serveur Node.js 20 avec un port alloué (ex. 3001).
2. Téléverser le même dépôt, renseigner `MANAGER_URL`, `MANAGER_API_KEY`, `MANAGER_ADMIN_KEYS_JSON`.
3. Commande de démarrage : `bash -c "npm install --no-audit --no-fund && npm run build --workspace @nomite/web && npm run start --workspace @nomite/web"`.
4. Vérifier `/api/health` : `ready:true`, puis `/api/manager/health` et `/api/manager/state` (200).

## 5. Pelican
Pelican expose les mêmes variables et commandes de démarrage que Pterodactyl ; adapter seulement les chemins si l’œuf place le serveur dans un autre répertoire.

1. Créer deux serveurs Node.js 20 (bot/API et panneau Next), avec les mêmes œufs et ports que ci-dessus.
2. Téléverser l’archive du dépôt dans le répertoire du serveur, puis renseigner les variables dans l’onglet **Startup/Variables** (ou dans un `.env` local non versionné, permissions `600`).
3. Utiliser les mêmes commandes de démarrage que pour Pterodactyl : `bash -c "npm install --no-audit --no-fund && npm run db:generate && npm run db:deploy && npm start"` pour le bot, puis le build/start Next pour le panneau.
4. Vérifier `/health` et `/api/health` comme ci-dessus ; contrôler que les journaux de démarrage ne contiennent jamais la valeur de `VH_PARTNER_KEY`.

## 6. Contrôles après bascule
- Bot : `GET /health` → `ok:true`, guilde(s) et modules attendus, `cut:false`.
- Panel : `GET /api/health` → `ready:true` ; `GET /api/manager/health`, `/api/manager/state`, `/api/automations` → 200.
- Journaux : aucun `vhp_` en clair (hors masque `vhp_••••••••`), aucun en-tête `Authorization` ni jeton `Bearer` en clair.
- Journaliser la bascule et conserver la sauvegarde `nomite-export.dump` chiffrée.

## 7. Garde-fou clé API hors logs

- `VH_PARTNER_KEY` est **optionnelle** et strictement en variable d’environnement ou dans le gestionnaire de secrets de l’hébergeur : jamais dans Git, ni dans un `.env` versionné, ni dans une commande shell visible.
- Ne jamais imprimer la variable ni l’en-tête `Authorization`. Les modules de journalisation et le panneau ne doivent afficher qu’une clé masquée (`vhp_••••••••`) ou `[REDACTED]` ; les erreurs du runtime et des messages partenariats masquent aussi `Bearer [masqué]`.
- Après bascule, contrôle rapide des journaux :
  `docker logs nomite-bot 2>&1 | grep -E 'vhp_|Bearer|Authorization'` doit ne retourner que d’éventuels masques (`vhp_••••••••`, `Bearer [masqué]`, `Bearer [REDACTED]`), jamais une valeur complète ; adapter la commande à Pterodactyl/Pelican (console de logs du serveur).
- En cas de fuite suspectée : révoquer la clé auprès du fournisseur, la remplacer dans les variables de l’hébergeur, redémarrer le service et vérifier les journaux du fournisseur d’API.

> état : procédure rédigée et relue, non exécutée sur une instance Pterodactyl/Pelican dans cette PR.
