# Permissions et capacités des extensions (V2-08)

- **Validation stricte** : `extensionContractSchema` refuse les champs inconnus, les doublons et les formats invalides. Une capability suit `^[a-z][a-z0-9-]{1,31}$`, une permission est de la forme `namespace.action`. `validateExtensionManifestStrict()` contrôle en plus que la capability appartient au vocabulaire fermé `KNOWN_EXTENSION_CAPABILITIES` (commands, events, settings, webhooks, storage, tasks, http).
- **Refus par défaut** : `EXTENSION_ACCESS_DEFAULT` vaut `deny`. `authorizeExtensionCapability()` et `authorizeExtensionPermission()` n'accordent que ce qui est connu et explicitement déclaré dans le manifeste. Aucun joker (`*`) n'est accepté.
- Les contrats existants valides (dont School RP avec `school-rp.config`, `school-rp.view`, `commands`) restent acceptés ; les tests SDK historiques passent sans modification.
