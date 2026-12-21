# V2-68 — rapport de modération réutilisable

## Objectif

Ajouter une action de synthèse de modération réutilisable, rattachée à une commande existante, sans nouvelle commande slash et sans minuterie ni boucle de fond.

## Implémentation

- Sous-commande `/dossiers rapport` ajoutée au parent existant `dossiers` du module `sanctions` (version `1.3.0`).
- Mêmes périodes que `/dossiers stats` : 24 heures, 7 jours, 30 jours (défaut), 90 jours et tout l’historique, avec filtre facultatif `moderateur`.
- Rapport texte copiable : total, nombre de modérateurs actifs, répartition complète par type, classement des 10 modérateurs les plus actifs et mention du nombre de modérateurs non affichés.
- Sortie bornée à `1 800` caractères (`MODERATION_REPORT_MAX_CHARS`), sous la limite Discord de 2 000 caractères ; les libellés et identifiants sont compactés sur une ligne.
- Une requête agrégée `groupBy` exécutée à la demande lors de la commande ; aucune minuterie, aucun intervalle, aucune boucle de fond.
- Accès réservé aux membres ayant la permission « Exclure temporairement des membres », comme le reste du dossier.
- Aucune migration Prisma : les colonnes et index existants de `sanctions` suffisent.

## Slash

La sous-commande ne crée aucun nouveau parent : le plan slash reste à 435 commandes disponibles, 223 uniques et 23 ignorées. `dossiers` reste hors du regroupement de parents et tous les groupes restent sous 25 sous-commandes.

## Tests

- Tests purs du rapport : contenu, répartition par type, filtre modérateur, période vide, plafond de 10 modérateurs et borne de 1 800 caractères.
- Test du plan slash confirmant les compteurs 435 / 223 / 23 et l’absence de nouvelle commande ignorée.
