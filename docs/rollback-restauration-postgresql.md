# Rollback applicatif et restauration PostgreSQL (V1)

Ce document décrit la procédure de retour arrière en cas d'incident après un déploiement n0mit GestionBot -Ext. Il ne contient aucun secret : utiliser les variables d'environnement du service, jamais une valeur recopiée dans le dépôt ou dans un journal. Le masquage strict V2-36 s'applique aussi pendant un rollback ou une restauration : `VH_PARTNER_KEY` doit rester absente des sorties, erreurs et journaux (au mieux `vhp_••••••••` ou `[REDACTED]`). 

## 1. Rollback du code (avant de toucher à la base)

1. Sur Render, ouvrir le service, onglet **Deploys** : repérer le dernier déploiement sain et choisir **Rollback to this deploy** (le service repart sur l'image précédente).
2. Ou en Git : `git revert <sha du commit fautif>` puis pousser sur `main` (CI verte obligatoire avant fusion).
3. Vérifier `GET /health` : HTTP 200, `ok:true`, `status:"ok"`, `starting:false`, module `niveaux` masqué si `niveau` est chargé.
4. Pendant le démarrage, `/health` répond **503** avec `starting:true` : c'est l'état attendu, aucun faux `guilds:0/modules:[]` en 200.

## 2. Nature des migrations

- Les migrations Prisma (`prisma migrate deploy`) sont **forward-only** : il n'existe pas de `migrate undo`.
- Un rollback de code qui revient avant une migration ajoutant une colonne ou une table reste généralement compatible (colonnes/table en plus). En revanche, une migration destructive (suppression/renommage) exige une restauration de sauvegarde ou une migration compensatrice relue.
- Ne jamais lancer `prisma migrate reset` ni `db push --force-reset` sur la base de production.

## 3. Sauvegarde avant toute manipulation

```bash
# Sauvegarde complète, format personnalisé compressé
pg_dump "$DATABASE_URL" --format=custom --no-owner --file=nomite-$(date +%Y%m%d-%H%M).dump

# Vérifier que le fichier est lisible et non vide
pg_restore --list nomite-AAAAAMMJJ-HHMM.dump | head -20
```

Conserver la sauvegarde hors du serveur (poste chiffré ou stockage objet privé). Ne jamais la committer.

## 4. Restauration PostgreSQL

### Option A — Render PostgreSQL (offre gérée)

1. Ouvrir la base PostgreSQL dans Render, onglet **Backups** / **Recovery**.
2. Choisir le point de restauration antérieur à l'incident et restaurer vers une **nouvelle instance** (recommandé) plutôt que d'écraser la production.
3. Renseigner la nouvelle `DATABASE_URL` dans les variables d'environnement du service bot, puis redéployer.
4. Vérifier `/health`, les migrations (`prisma migrate status`) et un parcours de lecture (serveurs, modules).

### Option B — restauration manuelle depuis un dump

```bash
# Base vierge obligatoire pour une restauration propre
createdb nomite_restore
pg_restore --dbname="postgresql://utilisateur:motdepasse@hote:5432/nomite_restore" --no-owner --clean --if-exists nomite-AAAAAMMJJ-HHMM.dump
```

Puis pointer `DATABASE_URL` vers `nomite_restore`, redéployer et contrôler :

- `GET /health` en 200 `ok:true` ;
- `prisma migrate status` : aucune migration en attente ;
- lecture d'un serveur, des réglages de modules et du journal d'audit.

### Option C — Neon (si utilisé)

Neon propose la restauration ponctuelle (Point-in-Time Recovery) via la console : créer une branche à l'horodatage voulu, vérifier les données, puis basculer `DATABASE_URL` sur cette branche.

## 5. Reprise après restauration

1. Redémarrer le service (Render redéploie au changement de variable).
2. Attendre `/health` 200 `ok:true` (503 `starting` avant).
3. Vérifier les journaux Render : aucune trace de token de bot, de clé API, ni de secret en clair. Contrôle ciblé : `vhp_|Bearer|Authorization` ne doit ressortir que sous forme de masque (`vhp_••••••••`, `Bearer [masqué]`, `Bearer [REDACTED]`), jamais une clé ou un jeton complet.
4. Consigner l'incident : heure, commit, sauvegarde restaurée, contrôle effectué.

## 6. Contrôles automatiques V1 associés

- `v1-health-http.integration.test.ts` : 503 pendant le démarrage, 503 `degraded`, 200 seulement quand la reprise est terminée.
- `slash-sync.idempotence.test.ts` : `planSlashSync` stable sur 100 recalculs, aucune commande perdue ou dupliquée.
- `v1-secrets.test.ts` : aucune valeur de clé ou d'identifiant d'URL recopiée dans les erreurs, le rapport de configuration ou les messages d'action.
- `packages/core/src/observability.test.ts` et `apps/bot/src/v236-partner-masking.test.ts` : toute clé `vhp_…` est masquée dans la rédaction core, les erreurs HTTP, le snapshot panneau, le `lastError` du runtime et les messages partenariats ; `Bearer` est remplacé par `Bearer [masqué]` ou `Bearer [REDACTED]`.


## 7. Checklist post-déploiement (courte)

- [ ] `GET /health` répond HTTP 200 avec `ok:true`, `status:"ok"`, `starting:false` et les modules attendus.
- [ ] `prisma migrate status` : aucune migration en attente ; sauvegarde `pg_dump` chiffrée et lisible conservée hors serveur.
- [ ] `GET /api/health` / `/api/manager/health` / `/api/manager/state` répondent 200 et les données de lecture sont cohérentes.
- [ ] Journaux contrôlés (`vhp_|Bearer|Authorization`) : aucun secret en clair ; seuls les masques `vhp_••••••••`, `Bearer [masqué]` ou `[REDACTED]` sont tolérés, dans les journaux comme dans le panneau et les erreurs.
- [ ] Incident consigné (heure, commit, sauvegarde restaurée, contrôles effectués).
