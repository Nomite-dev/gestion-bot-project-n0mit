# Runbook de déploiement et rollback — n0mit GestionBot -Ext

## Avant chaque déploiement
1. Vérifier la CI verte : typecheck, Vitest, migrations Prisma et démarrage à blanc.
2. Vérifier qu’aucun secret ni fichier `.env` n’est ajouté au dépôt.
3. Identifier le dernier déploiement Render live et son commit.

## Déploiement
1. Fusionner uniquement après CI verte (squash merge).
2. Suivre le déploiement Render jusqu’au statut `live`.
3. Contrôler `/health` : `ok=true`, `guilds > 0`, modules attendus présents et `cut=false`.

## Rollback
1. Si `/health` échoue deux fois ou si le démarrage est rouge, préparer le retour au dernier déploiement live.
2. Utiliser `buildRollbackPlan` avec le service, le déploiement courant et le déploiement précédent.
3. Redéployer le commit précédent sans toucher aux variables d’environnement ni aux secrets.
4. Vérifier `/health`, consigner l’action et la cause dans le journal d’audit.

## Garde-fous
- Aucun secret dans les journaux d’audit : les clés sensibles sont masquées par `redactAuditMetadata`.
- Un rollback exige une approbation et deux déploiements distincts.
- Les actions admin sont tracées avec acteur, action, cible, serveur et horodatage.

## Panel web (apps/web)

Variables à définir dans le service Render du panel (ou dans un `.env` local), jamais dans le dépôt :
- `MANAGER_URL` : URL https du manager (http accepté uniquement vers localhost) ;
- `MANAGER_API_KEY` : clé API du manager, envoyée en `Authorization: Bearer` côté serveur uniquement ;
- `MANAGER_ADMIN_KEYS_JSON` : tableau JSON d'empreintes `{ id, fingerprint, scopes, ... }`, sans aucune clé brute.

Garde-fous actifs :
- le panel refuse de servir les routes manager (`/api/manager/health`, `/api/manager/actions`) avec un 503 `panel_non_configure` si une variable manque ou est invalide ;
- `/api/health` expose `ready` et la liste des problèmes de configuration, sans jamais recopier de valeur secrète ;
- en-têtes de sécurité ajoutés par Next (X-Frame-Options DENY, nosniff, Referrer-Policy, Permissions-Policy, HSTS) ;
- la CI construit `apps/web` en mode production à chaque PR.

Recette avant mise en ligne : renseigner les trois variables, vérifier `/api/health` (`ready: true`) puis `/api/manager/health` (200), et tester une action admin avec une clé d'empreinte valide.
