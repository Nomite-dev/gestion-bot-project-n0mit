# SDK d’extensions — connecteurs externes (V2-51)

## Portée Phase 3
Le socle de connecteurs externes est fourni **hors production par défaut** : `EXTERNAL_CONNECTORS_ENABLED_BY_DEFAULT = false` et tout nouveau connecteur démarre en statut `draft`, donc bloqué à l’exécution. Il vit dans `packages/sdk/src/external-connector.ts` et est exporté par `@nomite/sdk`.

## Statuts de revue et publication
Statuts autorisés : `draft`, `pending_review`, `approved`, `invalid`.
Seul `approved` autorise `execute()`. Tout autre statut retourne `{ ok: false, status: 'blocked' }` **avant** le moindre appel réseau. `ConnectorPublicationRegistry` centralise ces statuts (lecture, mise à jour, `assertApproved`), avec horodatage et motif masqué.

## Contrat HTTP
- Endpoint **HTTPS obligatoire** ; méthode `POST`, corps JSON.
- En-têtes sortants : `x-nomite-extension`, `x-nomite-timestamp`, `x-nomite-signature: sha256=<HMAC-SHA256(secret, timestamp + "." + body)>`.
- La réponse doit porter `x-nomite-timestamp` et `x-nomite-signature` valides pour le corps reçu, dans la tolérance configurée (5 min par défaut). Une signature absente, invalide ou expirée est rejetée (`provider_error`, message « signature HMAC invalide »).
- Taille de réponse limitée (`maxResponseBytes`, 64 Kio par défaut), vérifiée sur `content-length` puis sur la taille réelle du corps.
- Timeout strict (`timeoutMs`, 5 s par défaut) via `AbortSignal` et course de délai.
- Les secrets (`vhp_…`, jetons, mots de passe) sont masqués par `maskProviderSecrets` dans toutes les erreurs et motifs de revue ; ne jamais journaliser le secret ni le corps signé complet.

## Résilience
Chaque connecteur passe par `ExtensionProviderGuard` : les erreurs, timeouts et signatures invalides deviennent `provider_error` sans faire tomber le bot ; après `failureThreshold` échecs consécutifs, le disjoncteur s’ouvre pendant `cooldownMs` puis un essai de rétablissement est permis. La santé (`health()`) expose l’état, les compteurs et la dernière erreur masquée.

## Exemple
```ts
const registry = new ConnectorPublicationRegistry();
const connector = new ExternalHttpConnector({
  extensionId: 'vps-bridge',
  endpoint: 'https://vps.example.test/webhook',
  secret: process.env.CONNECTOR_HMAC_SECRET ?? '',
  registry, // démarre en draft
});
connector.setStatus('approved', 'revue sécurité validée');
const result = await connector.execute({ event: 'server_check' });
if (!result.ok) console.warn(result.status, result.error);
```

## Tests
`packages/sdk/src/external-connector.test.ts` : blocage des statuts non approuvés, signature HMAC invalide rejetée, timeout → `provider_error`, réponse trop volumineuse, disjoncteur et masquage des secrets.
