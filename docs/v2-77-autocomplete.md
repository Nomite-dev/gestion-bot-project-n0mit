# V2-77 - autocomplétion bornée des commandes clés

- Version publique : 0.3.13. Compteurs slash inchangés : **435 / 223 / 23**. Migrations : **25 migrations** inchangées, aucune nouvelle.
- Handlers bornés à 25 choix et 800 ms, filtrage normalisé, déduplication et repli sur liste vide en cas d'erreur, de timeout ou d'interaction expirée.
- Sources : rôles, tags, sanctions, tickets, modules, suggestions et sondages.
- Commandes branchées : tag, gestion des rôles, couper-module, ticket-fermer2, dossiers retirer, suggestions traiter/commenter, sondage-resultats.
- Aucune nouvelle commande slash et aucune réécriture globale des fichiers de commandes.

## Écarts non testés
- Aucune interaction d'autocomplétion réelle dans le client Discord mobile ou desktop.
- Les requêtes Prisma de production ne sont pas exécutées dans les tests ; les sources sont injectées par des ports simulés.
- Le rendu Discord des suggestions longues reste contrôlé par les limites de 100 caractères du module.
