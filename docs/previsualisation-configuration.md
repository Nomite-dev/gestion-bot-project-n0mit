# Prévisualisation des configurations

Le moteur `@nomite/core` `config-preview` valide un patch avec le schéma Zod du module, calcule le diff avant/après, estime l’impact (champs, membres, salons, risque) et exige un jeton de confirmation avant d’appeler la transaction de mutation.

- `previewConfigChange({ schema, before, patch, context })`
- `applyConfigPreview(preview, confirmation, transaction)`

Aucune transaction n’est exécutée si la validation échoue ou si le jeton ne correspond pas.
