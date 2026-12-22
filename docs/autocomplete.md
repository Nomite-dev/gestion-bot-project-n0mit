# Autocomplétion des commandes clés

- Limite Discord : **25 choix maximum** par réponse ; délai de repli **800 ms** puis réponse vide, sans exception remontée au routeur.
- Filtrage insensible à la casse et aux accents, déduplication par valeur, priorité aux préfixes.
- Sources branchées : noms de rôles, tags du serveur, identifiants de sanctions et tickets, noms de modules, suffixes de suggestions et identifiants de sondages.
- Repli propre : source indisponible, base lente, interaction expirée ou option non reconnue renvoient une liste vide.
- Aucune nouvelle commande slash : compteurs **435 / 223 / 23** inchangés. Aucune migration : **25 migrations** inchangées.
- Les options autocomplétées sont déclarées sur les commandes existantes ; les sous-commandes groupées conservent leur routage actuel.

## Limites

- L'autocomplétion ne remplace pas la validation serveur : chaque commande vérifie toujours permissions, cible et identifiant.
- Les suggestions de modules proviennent des modules connus du processus et des réglages botModule du bot ; une base indisponible laisse les noms statiques.
