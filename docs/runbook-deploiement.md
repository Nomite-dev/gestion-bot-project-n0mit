# Runbook de déploiement et rollback — Nomite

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
