# V2-20 — Supervision presets, licences/quotas RP et diagnostic

Le panneau intégré consomme un nouvel endpoint authentifié `GET /api/panel-ops`, construit par `apps/bot/src/panel-v220.ts`.

## Contenu exposé

- **Presets et automatisations** : catalogue embarqué (`AUTOMATION_PRESETS`), packs de démarrage, presets installés/actifs par serveur, état du runtime (`automationsLoaded`, compteurs, dernière erreur, journal limité).
- **Licences et quotas RP** : compteurs par état, plans premium/gratuits, quota RP utilisé/restant/illimité par bot. Les clés restent masquées via `maskLicenceKey`.
- **Diagnostic** : contrôles par bot/salon/rôle, compteurs ok/absent/cassé, alertes et synthèse serveur (`/health`).

## Sécurité

Aucun secret n'est renvoyé : `redactSecrets` masque Bearer, `token=`, `api_key=`, etc., les clés `NT-…` sont masquées dans tous les textes et les tokens Discord sont remplacés par `[REDACTED]`. Aucune nouvelle commande, aucune migration Prisma et aucune dépendance client ajoutée.
