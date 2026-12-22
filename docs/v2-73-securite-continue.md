# V2-73 — Sécurité continue

Date : 2026-12-22. Version publique : **0.3.9**. Aucune nouvelle commande slash (435 / 223 / 23), aucune migration.

## Objectif

Compléter le levier §3.6 sans réécrire les fichiers volumineux : rotation et ré-chiffrement, absence de fuite de secrets dans les journaux et l'audit, protection CSRF/rate-limit durable, permissions d'invitation minimales.

## Changements

- **Ré-chiffrement idempotent** : `reencryptSecret` dans `packages/core/src/crypto.ts` déchiffre avec l'ancienne clé, chiffre avec la nouvelle et retourne le jeton inchangé s'il est déjà migré. La procédure `docs/rotation-secrets.md` l'utilise dans une boucle Prisma sans journaliser de token.
- **Audit sans secret** : `redactAuditMetadata` assainit les chaînes et les listes imbriquées, en plus des clés sensibles. `createAdminAuditEntry` et `formatAuditLine` assainissent aussi acteur, action, cible et serveur.
- **Logger sûr** : `createLogger` masque le message et les métadonnées par `redactSecrets` avant sérialisation et empêche les métadonnées d'écraser les champs fixes.
- **HTTP panneau** : le limiteur POST par IP est borné en mémoire (purge des fenêtres expirées et éviction du plus ancien), et le cookie CSRF encode sa valeur avec un âge borné.
- **Invitation Discord** : retrait des permissions non utilisées `MentionEveryone` et `ManageWebhooks` ; `Administrator` reste exclu.

## Tests

- `crypto.test.ts` : rotation, idempotence, refus de clé identique ou de contenu illisible.
- `audit.test.ts` : masquage des chaînes sensibles dans les métadonnées, listes et champs d'entrée.
- `logger.test.ts` : masquage des secrets et impossibilité d'écraser les champs fixes.
- `v255-http-security.test.ts` : borne mémoire du limiteur et encodage du cookie CSRF.
- `invite-permissions.test.ts` : absence d'Administrateur, MentionEveryone et ManageWebhooks.
- `v273-securite-continue.test.ts` : garde de contenu sur la documentation et les modules ciblés.

## Non testé en conditions réelles

La rotation complète d'une clé Render sur des bots connectés n'est pas exécutée pendant la CI ; elle est couverte par les tests unitaires de chiffrement et la procédure revue.
