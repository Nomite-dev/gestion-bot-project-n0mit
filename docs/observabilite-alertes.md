# Observabilité et alertes du panel

Le module `@nomite/core` `observability` fournit :

- `detailedHealthComponents` : état détaillé du bot, du panel web, de PostgreSQL et des migrations.
- `buildObservabilityReport` : rapport agrégé (`ok`, `status`, `components`, `alerts`, `errors`) avec masquage systématique des secrets (jetons, mots de passe, URLs avec identifiants, clés d'API).
- `healthAlertTransitions` : alertes de passage `ok → degraded/down` et retour à la normale.

La route panel `/api/health/detailed` expose ce rapport sans divulguer de configuration sensible. Les erreurs sont tronquées et expurgées avant remontée.
