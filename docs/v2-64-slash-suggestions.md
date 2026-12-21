# V2-64 — Catalogue slash allégé et suggestions enrichies

## 1. §4 / §12 Slash & catalogue

- Ajout de trois parents de regroupement dans le plan slash : `outils-finance`, `outils-dates` et `outils-nombres`.
- Les commandes orphelines concernées restent disponibles en préfixe et dans l’aide avec leurs alias ; elles sont simplement repliées en sous-commandes slash de leur parent.
- `/antiraid garde` reste porté par la commande module `/antiraid` (sous-commande existante) et n’ajoute aucun orphelin top-level ; `garde` legacy reste rattachée à `mod`.
- Résultat attendu : commandes ignorées sous la limite de 30, sans retirer de commande réelle du registre.

## 2. §10 / §12 Qualité produit — suggestions

- Nouveau statut `in_progress` (« en cours ») dans les libellés, couleurs et choix de statut.
- Nouvelle sous-commande `/suggestions commenter` : identifiant, commentaire (3 à 300 caractères) et statut facultatif ; mise à jour de la base, audit et embed du salon si le message existe encore.
- Garde-fou anti-farm sur `/suggestion` : blocage des doublons récents (24 h, comparaison insensible à la casse et aux accents) et cooldown de 10 minutes par auteur.
- Aucune migration Prisma : les champs existants `status`, `moderatorId` et `reason` suffisent.

## 3. Validation

- Tests Vitest dédiés : regroupement slash et seuil des ignorées, statut/commentaire et anti-farm des suggestions.
- Non testé en Discord réel : rendu de l’édition d’embed et comportement des boutons de suggestions dans un serveur actif.
