# Nomite — plateforme de bots de gestion Discord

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
- `REGISTRY.slashPayloads()` decide 100 commandes globales et le reste par serveur (limite Discord) ;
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
  "author": "Nomite",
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

## Panneau
`GET /` sert le panneau, protege par `ADMIN_TOKEN`. Pages : Bots, Serveurs, Communaute,
Licences, Journal, Deploiement, Reglages. API : `/api/state`, `/api/metrics`,
`/api/bots/:id/community`, `/api/bots/:id/channels`, `/api/bots/:id/settings`.
