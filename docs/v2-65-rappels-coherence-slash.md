# V2-65 — Rappels bornés et contrôle des parents slash

## 1. §10 / §11 Fonctions utiles — module isolé rappels

Nouveau module isolé `modules/rappels` (`@nomite/module-rappels`, version `1.0.0`, id `rappels`) :

- commande module `rappel` (exposée en slash sous `/outils-dates rappel`) avec options `action` (`creer`, `lister`, `annuler`), `duree`, `texte` et `identifiant` ;
- bornes strictes : **25 rappels actifs par serveur**, **5 par membre**, durée de **30 secondes à 7 jours**, texte de **280 caractères maximum** (nettoyé et tronqué) ;
- persistance dans les réglages du module (`settingsSchema` Zod), **sans migration Prisma** : le compteur de migrations reste à 25 ;
- **une seule minuterie par serveur et par bot**, réarmée vers le prochain rappel avec un report maximal de 24 h, `unref()` pour ne pas retenir le processus, reprise au démarrage via l’événement `ready` ;
- chaque rappel échu est retiré du stock après tentative d’envoi, y compris si le salon a disparu ou si l’envoi échoue : pas de nouvelle tentative en boucle infinie ;
- envoi avec mention autorisée uniquement pour le propriétaire du rappel.

## 2. §6 / §7 Finitions — cohérence des parents slash et écart restant

Le module `rappel` est replié dans le parent existant `outils-dates` (`echeance`, `semaine`, `rappel`). Comme la commande module est prioritaire dans le plan, le parent `outils-dates` est désormais publié en slash au lieu d’être ignoré, sans augmenter le total des ignorées.

Le helper `apps/bot/src/slash-coherence.ts` (`checkSlashParentCoherence`) contrôle, pour `outils-finance`, `outils-dates` et `outils-nombres` :

- présence unique du parent dans le plan (global, par serveur ou ignorées) ;
- absence d’enfant fuité en top-level ;
- description non vide et ≤ 100 caractères, options de type sous-commande, descriptions non vides, noms uniques, options rattachées au groupe et ≤ 25 sous-commandes.

Résultat attendu avec les 19 autres commandes modules actives et la nouvelle commande module (20 au total) :

| Mesure | Valeur |
|---|---:|
| Commandes disponibles | 435 |
| Commandes uniques après regroupement | 223 |
| Globales | 100 |
| Par serveur | 100 |
| **Commandes ignorées** | **23** |

Le plan bot seul reste à 204 commandes uniques et 4 ignorées ; avec les modules actifs, il passe à 223 uniques et 23 ignorées, seuil respecté.

L’écart restant est donc de **23 commandes ignorées**, toujours sous le seuil de 30 ; `outils-finance` et `outils-nombres` restent dans ce surplus, tandis que `outils-dates` est publié. Les commandes concernées restent accessibles en préfixe et dans l’aide.

## 3. Validation

- Tests Vitest dédiés : `modules/rappels/src/v265-rappels.test.ts` (durées, bornes, minuterie, annulation) et `apps/bot/src/v265-slash-coherence.test.ts` (plan avec `rappel`, 23 ignorées, détection d’incohérences).
- Contrôle statique TypeScript et CI Vitest à exécuter sur la PR.
- Non testé en Discord réel : rendu de `/outils-dates rappel`, livraison effective après redémarrage Render et comportement de la minuterie sur plusieurs serveurs actifs.
- Aucune migration Prisma attendue (25 migrations).
