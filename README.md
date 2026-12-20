# n0mit GestionBot -Ext — plateforme de bots de gestion Discord

Une seule application Render, plusieurs bots, un tableau de bord d'administration.

## Demarrage local
1. `cp .env.example .env` puis remplir `DATABASE_URL`, `ADMIN_TOKEN`, `BOT_ENCRYPTION_KEY`, `MODULES_DIR`, `LOG_LEVEL`.
2. `npm install`
3. `npm run db:deploy`
4. `npm run dev`

## Variables d'environnement
| Variable | Role |
|---|---|
| `DATABASE_URL` | Postgres (Neon). Migrations appliquees au demarrage. |
| `ADMIN_TOKEN` | Jeton du panneau, envoye en en-tete `x-admin-token`. |
| `BOT_ENCRYPTION_KEY` | Cle de chiffrement des jetons Discord stockes en base. |
| `MODULES_DIR` | Dossier des extensions (defaut `apps/bot/extensions`). |
| `LOG_LEVEL` | `debug`, `info`, `warn`, `error`. |
| `DEPLOY_HOOK_URL` | Optionnel, redeploiement depuis le panneau. |

## Architecture des commandes
Tout passe par `apps/bot/src/registry.ts`, source unique de verite :
- `REGISTRY.get(nom)` resout le nom **et les alias** (`pic` vers `avatar`, `clear` vers `purge`) ;
- `REGISTRY.byCategory` alimente `!aide` (menu deroulant, 6 commandes par page) ;
- `planSlashSync()` (`apps/bot/src/slash-sync.ts`) construit le plan de publication : dedoublonnage par nom (modules puis bot), 100 premieres commandes uniques en global, 100 suivantes en commandes de serveur, et le surplus est liste dans `skipped`, journalise et signale dans les diagnostics (`overSlashLimit`) — jamais tronque en silence. Le prefixe et l'aide couvrent tout le registre ; voir `docs/slash-sync.md` ;
- `REGISTRY.stats()` expose les compteurs au panneau.

Ajouter une commande : une entree dans `COMMANDS` (ou `PACKS`), elle apparait partout
prefixe, slash, aide, panneau, sans autre modification.

## Systeme d'extensions
Une extension est un dossier dans `MODULES_DIR` avec un `manifest.json`. Aucun code serveur
n'est execute, une extension cassee ne peut donc pas empecher le demarrage.

```json
{
  "name": "reglement",
  "version": "1.0.0",
  "description": "Reglement et partenariat",
  "author": "n0mit GestionBot -Ext",
  "category": "Administration",
  "commands": [
    { "name": "reglement", "description": "Affiche le reglement", "response": "Bienvenue...", "permission": "admin" }
  ]
}
```

- `name` : identifiant unique, en minuscules.
- `commands[].permission` : `admin`, `manageroles`, `moderate`, `banmembers`, `kickmembers`, `managemessages` ou `none`.
- `commands[].response` : texte envoye (2000 caracteres max).
- Une extension invalide est ignoree et signalee dans le journal, les autres continuent de charger.

Deposer une extension : copier le dossier dans `apps/bot/extensions/<nom>/`, redemarrer le service.
Les commandes de l'extension suivent exactement le meme chemin que les commandes natives
(prefixe, slash, aide, permissions).

## Panel web (apps/web) — accès
- **Local** : lancer le manager/API bot sur `http://localhost:3100` (`HEALTH_PORT=3100 npm run dev`), renseigner `MANAGER_URL=http://localhost:3100`, `MANAGER_API_KEY` et `MANAGER_ADMIN_KEYS_JSON` (empreintes uniquement), puis `npm run dev --workspace @nomite/web` et ouvrir `http://localhost:3000`.
- **Service Render dédié** : créer un second Web Service Node sur ce dépôt (build `npm install && npm run build --workspace @nomite/web`, start `npm run start --workspace @nomite/web`, health check `/api/health`) avec `MANAGER_URL`, `MANAGER_API_KEY` et `MANAGER_ADMIN_KEYS_JSON`. Le service `nomite-bot` reste l'API manager et le bot Discord.
- Détail : `docs/panel-web-acces.md`. Le nom de produit affiché est **n0mit GestionBot -Ext** ; les identifiants techniques `@nomite/*` et le service Render `nomite-bot` restent inchangés.

## Panneau
`GET /` sert le panneau, protege par `ADMIN_TOKEN`. Pages : Bots, Serveurs, Communaute,
Licences, Journal, Deploiement, Reglages.

Depuis la page Serveurs : Configurer (prefixe, salons, arrivee), Roles (liste, attribution et
retrait a un membre), Annonce (publication dans un salon), Quitter.

API : `/api/state`, `/api/selfcheck` (compte des commandes, categories, modules, base),
`/api/metrics`, `/api/overview`, `/api/bots/:id/community`, `/api/bots/:id/channels`,
`/api/bots/:id/settings`, `/api/bots/:id/guilds/:gid/roles`,
`POST /api/bots/:id/guilds/:gid/role` (`userId`, `roleId`, `action` add|remove),
`POST /api/bots/:id/guilds/:gid/announce` (`channelId`, `text`), `POST /api/update`.

## Reglages Discord
Tout se regle dans Discord, sans passer par le panneau : `!config` (prefixe, accueil, journal
et filtres par categorie, automod, antiraid, modules, tickets, tirages, licence), `!aide`
(menu deroulant par categorie, recherche, pagination), `!modpanel` (sanctions rapides),
`!rolemenu` (menu de roles a selection).
