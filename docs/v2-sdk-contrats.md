# SDK public V2 — contrat stabilisé (V2-07)

La surface publique de `@nomite/sdk` est stabilisée en version **2.0.0** (`SDK_CONTRACT_VERSION`).
Toute évolution incompatible passe par une nouvelle version majeure ; une extension déclare
`sdkVersion` et `apiVersion: 1` dans son contrat.

## Fonctions publiques garanties

`defineModule`, `runIsolated`, `validateModuleSettings`, `parseModuleSettings`,
`moduleSettingsOrDefaults`, `mergeModuleSettings`, `resolveLoadOrder`,
`validateDependencies`, `assertValidDependencies`, `validateExtensionContract`,
`freezeContract`, `evaluateQuarantine`, `getSdkPublicContract`, `assertSdkCompatibility`.

Erreur publique : `ModuleContractError`. Constante de référence : `SDK_PUBLIC_SURFACE`
(profondément gelée), accessible aussi via `getSdkPublicContract()`.

## Compatibilité

`assertSdkCompatibility({ sdkVersion, apiVersion })` refuse une API d'extension inconnue,
un `sdkVersion` non semver ou une version majeure différente de 2. Les interfaces
`ExtensionContractV2`, `OutboundWebhookEventV2` et `FROZEN_V2_INTERFACES` restent
inchangées et couvertes par les tests existants. `modules/school-rp`, qui importe
`defineModule` depuis `@nomite/sdk`, n'est pas modifié.
