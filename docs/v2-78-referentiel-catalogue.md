# V2-78 - référentiel et garde-fous catalogue

- Version publique : 0.3.14. Aucune nouvelle commande slash : **435 / 223 / 23** inchangés. Migrations : **25 migrations** inchangées, aucune nouvelle.
- Référentiel docs/referentiel-commandes.md recalé sur les 415 commandes natives, les 12 catégories, les permissions, les statuts et les alias.
- Garde-fous Vitest dédiés : compteurs exacts du plan slash, liste figée des 23 commandes ignorées, alias canoniques sans conflit ni alias mort, cohérence du référentiel et couverture de l’aide.
- Aucune réécriture globale de bots.ts, http.ts, packs.ts ou packs3.ts.

## Écarts non testés
- Aucune synchronisation Discord réelle des commandes slash dans cet environnement ; le plan est vérifié par les tests et les compteurs de production.
- Les 23 commandes ignorées restent hors slash et ne sont vérifiées qu’en préfixe et dans l’aide.
