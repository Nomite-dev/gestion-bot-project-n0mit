# Préparation V2 — SDK et contrats

Interfaces gelées dans `@nomite/sdk` :

- `ExtensionContractV2` et `extensionContractSchema` (version API `1`, version SDK `2.0.0-draft`).
- `OutboundWebhookEventV2` et `outboundWebhookEventSchema` (version webhook `1`, événements typés).
- `FROZEN_V2_INTERFACES` : objet profondément gelé servant de référence.

Garde-fous `quarantine` : événements inconnus, charge utile trop volumineuse, signature absente/invalide, cible privée ou locale et trop de tentatives sont refusés et mis en quarantaine. Les modules existants, dont `school-rp`, ne sont pas modifiés.
