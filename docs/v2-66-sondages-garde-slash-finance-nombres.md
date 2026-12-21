# V2-66 — Garde-fou des sondages et stabilité slash

## 1. §5 / §10 Produit — garde-fou anti-farm et statut des sondages

Le module isolé existant `sondages` passe en version `1.2.0` avec un garde-fou pur et borné dans `modules/sondages/src/guard.ts` :

- **statut réel** : le contrôle utilise `effectiveLifecycleStatus` et refuse un vote si le sondage est `scheduled`, `ended` ou `cancelled`, y compris lorsque la date de fin est dépassée alors que le statut stocké est encore `active` ; dans ce dernier cas, le statut est clôturé une seule fois en `ended` ;
- **anti-farm** : un seul vote par membre est conservé dans la carte des votes (un changement remplace le précédent), un doublon sur la même option est refusé, l’option doit être dans les bornes et l’identifiant du votant doit être un identifiant Discord plausible ;
- **cooldown court** : deux modifications du même vote sont espacées de 2 secondes par défaut, sans minuterie, sans intervalle et sans boucle infinie ;
- **mémoire bornée** : le suivi du cooldown est limité à 500 entrées, les plus anciennes étant évincées automatiquement ; aucune croissance illimitée en mémoire.

Aucune nouvelle commande slash n’est ajoutée et aucune migration Prisma n’est nécessaire : le compteur reste à **25 migrations**.

## 2. §4 / §12 Slash — vérification de outils-finance et outils-nombres

Vérification effectuée sur les groupes de `slash-groups.ts` :

- le parent `calculs` est déjà à **25 sous-commandes sur 25** (limite Discord) ;
- `outils-finance` porte 4 sous-commandes et `outils-nombres` 7 sous-commandes ;
- les replier dans `calculs` donnerait 36 sous-commandes, au-delà de la limite de 25 ;
- les fusionner entre eux imposerait un nouveau parent et modifierait les chemins publics `/outils-finance` et `/outils-nombres` déjà documentés et testés.

Décision : conserver les deux parents distincts et les **documenter proprement dans les 23 commandes ignorées**. Le plan reste à **435 commandes disponibles, 223 uniques, 100 globales, 100 par serveur et 23 ignorées**. `outils-dates` reste publié grâce à la sous-commande `rappel`.

## 3. Validation

- Tests Vitest dédiés : `modules/sondages/src/v266-poll-guard.test.ts` (statuts, bornes, doublon, cooldown, mémoire bornée) et `apps/bot/src/v266-slash-finance-nombres.test.ts` (23 ignorées stables, preuve de saturation de `calculs`).
- `docs/slash-sync.md` est complété avec la vérification V2-66.
- Non testé en conditions réelles : clic de bouton Discord et cooldown en production ; le comportement est couvert par les fonctions pures et la CI Vitest.
