# SDK d’extensions et connecteurs externes (V2-51 → V2-53)

## Portée et drapeaux
Le socle de connecteurs externes vit dans `packages/sdk/src/external-connector.ts` et est exporté par `@nomite/sdk`. Il est **hors production par défaut** : `EXTERNAL_CONNECTORS_ENABLED_BY_DEFAULT = false` côté SDK, et le bot applique le même défaut via la variable d’environnement `EXTERNAL_CONNECTORS_ENABLED_BY_DEFAULT`. Sans valeur explicite (ou avec `false`), aucun connecteur n’est activé automatiquement : tout nouveau connecteur démarre en statut `draft`, donc bloqué à l’exécution. Le blueprint Render du service `nomite-bot` déclare explicitement `EXTERNAL_CONNECTORS_ENABLED_BY_DEFAULT=false`.

Valeurs acceptées pour le drapeau : `1/true/oui/yes/on` activent, `0/false/non/no/off` désactivent, toute autre valeur retombe sur le défaut (`false`).

## Runtime bot (V2-53)
`apps/bot/src/connector-runtime.ts` branche le SDK dans le processus bot :

- `ConnectorRuntime` détient un `ConnectorPublicationRegistry` et un `ExtensionProviderGuard` partagés par tous les connecteurs.
- `registerConnector({ extensionId, endpoint, secret, status?, reason? })` :
  - valide l’identifiant, l’endpoint HTTPS et la présence du secret HMAC ;
  - si le drapeau est désactivé, une demande `approved` est ramenée à `pending_review` (`downgraded: true`) et un enregistrement sans statut reste `draft` ;
  - si le drapeau est activé explicitement, un enregistrement sans statut est `approved`.
- `setStatus(extensionId, status, reason?)` : seule voie d’approbation **humaine** après revue ; accepte `draft`, `pending_review`, `approved`, `invalid`.
- `execute(extensionId, payload)` : ne lève jamais. Connecteur inconnu ou non approuvé → `{ ok: false, status: 'blocked', durationMs: 0 }` **avant tout appel réseau**. Toute erreur imprévue devient `provider_error` avec message masqué.
- `snapshot()` : vue santé sans secret, exposée dans `GET /health` sous `externalConnectors` (et rafraîchie à chaque requête via l’option `connectors` de `startServer`).

Forme de `externalConnectors` dans `/health` :
```json
{
  "enabledByDefault": false,
  "sdkDefault": false,
  "total": 0,
  "approved": 0,
  "blocked": 0,
  "draft": 0,
  "pendingReview": 0,
  "invalid": 0,
  "connectors": []
}
```
Chaque entrée de `connectors` porte `extensionId`, `status`, `approved` et `health` (`status`, `failures`, `totalCalls`, `totalFailures`, `inFlight`, `circuitOpen`, `lastStatus`, `lastError` masqué). Aucun endpoint complet, aucun secret ni corps signé n’y figure.

## Statuts de revue et publication
Statuts autorisés : `draft`, `pending_review`, `approved`, `invalid`.
Seul `approved` autorise `execute()`. Tout autre statut retourne `{ ok: false, status: 'blocked' }` avant le moindre appel réseau. `ConnectorPublicationRegistry` centralise ces statuts (lecture, mise à jour, `assertApproved`), avec horodatage et motif masqué.

## Contrat HTTP
- Endpoint **HTTPS obligatoire** ; méthode `POST`, corps JSON.
- En-têtes sortants : `x-nomite-extension`, `x-nomite-timestamp`, `x-nomite-signature: sha256=<HMAC-SHA256(secret, timestamp + "." + body)>`.
- La réponse doit porter `x-nomite-timestamp` et `x-nomite-signature` valides pour le corps reçu, dans la tolérance configurée (5 min par défaut). Une signature absente, invalide ou expirée est rejetée (`provider_error`, message « signature HMAC invalide »).
- Taille de réponse limitée (`maxResponseBytes`, 64 Kio par défaut), vérifiée sur `content-length` puis sur la taille réelle du corps.
- Timeout strict (`timeoutMs`, 5 s par défaut) via `AbortSignal` et course de délai.
- Les secrets (`vhp_…`, jetons, mots de passe) sont masqués par `maskProviderSecrets` dans toutes les erreurs et motifs de revue ; ne jamais journaliser le secret ni le corps signé complet.

## Résilience
Chaque connecteur passe par `ExtensionProviderGuard` : les erreurs, timeouts et signatures invalides deviennent `provider_error` sans faire tomber le bot ; après `failureThreshold` échecs consécutifs (3 par défaut), le disjoncteur s’ouvre pendant `cooldownMs` (30 s par défaut) puis un essai de rétablissement est permis. `maxConcurrent` vaut 2 par défaut. La santé (`health()`) expose l’état, les compteurs et la dernière erreur masquée.

## Ajouter une extension — guide pas à pas

### 0. Choisir le bon format
- **Module interne** : code TypeScript chargé dans le processus bot depuis `MODULES_DIR`, déclaré avec `defineModule` (`packages/sdk/src/module.ts`). Pas de réseau externe ni de HMAC.
- **Connecteur externe** : service sur un VPS ou une API tierce, joint en HTTPS signé HMAC via `ConnectorRuntime`. C’est le seul format qui exige une revue de publication.

### 1. Déclarer le manifeste (contrat V2)
`validateExtensionManifestStrict` impose un schéma strict, sans champ supplémentaire :
```json
{
  "id": "vps-bridge",
  "name": "Pont VPS",
  "version": "1.0.0",
  "sdkVersion": "2.0.0",
  "apiVersion": 1,
  "capabilities": ["http", "webhooks"],
  "webhookEvents": ["ticket.created"],
  "permissions": ["tickets.read", "http.call"]
}
```
- `id` : `^[a-z][a-z0-9-]{1,31}$`, sans doublon.
- `version` : `X.Y.Z` ; une mise à jour ne peut ni rétrograder ni sauter de version majeure (`ExtensionLifecycleManager`).
- `sdkVersion` : version SDK attendue ; `apiVersion` : `1`.
- `webhookEvents` : uniquement dans la liste fermée `bot.connected`, `bot.disconnected`, `guild.joined`, `guild.left`, `module.cut`, `sanction.applied`, `ticket.created`, `ticket.closed`, `giveaway.ended`.

### 2. Déclarer capacités et permissions
- Vocabulaire fermé des capacités : `commands`, `events`, `settings`, `webhooks`, `storage`, `tasks`, `http`. Toute autre valeur est refusée.
- Permissions au format `namespace.action` (ex. `tickets.read`), sans joker (`*` interdit).
- Tout est **refusé par défaut** : une capacité ou permission non déclarée n’est jamais accordée (`authorizeExtensionCapability`, `authorizeExtensionPermission`). Ne demander que le strict nécessaire.

### 3. Suivre le cycle de vie et la revue
`ExtensionLifecycleManager` : `install` → `installed`, `activate` → `active`, `deactivate` → `disabled`, `markFailed` → `failed` (réinstallation requise). En parallèle, le connecteur reste en `draft` ou `pending_review` tant qu’une revue humaine n’a pas appelé `setStatus(id, 'approved', 'revue sécurité validée')`. En production, ne jamais passer `EXTERNAL_CONNECTORS_ENABLED_BY_DEFAULT` à `true` pour contourner cette revue.

### 4. Tester en local
- Écrire un test Vitest avec un `fetchImpl` injecté qui renvoie une réponse signée par `signWebhookPayload(secret, timestamp, body)` ; ne jamais committer de vrai secret.
- Vérifier : blocage si non approuvé (aucun appel réseau), HMAC invalide rejeté, timeout → `provider_error`, réponse > `maxResponseBytes` rejetée, disjoncteur ouvert après `failureThreshold` échecs puis rétabli après `cooldownMs`, secret absent de `snapshot()`.
- Lancer `npx vitest run apps/bot/src/connector-runtime.test.ts` (et la suite SDK `packages/sdk/src/external-connector.test.ts`).

### 5. Déployer
- **Module interne** : déposer le dossier sous `modules/<id>/` avec `src/index.ts` exportant `defineModule(...)`, vérifier `permissions`/`dependsOn`, puis redémarrer le bot. Aucun drapeau connecteur requis.
- **VPS externe** : exposer un endpoint HTTPS qui vérifie `x-nomite-timestamp` + `x-nomite-signature` sur `timestamp.body`, répond en JSON avec les deux en-têtes signés, limite sa réponse à 64 Kio et reste sous 5 s. Stocker le secret HMAC uniquement dans l’environnement du VPS et dans la configuration secrète du bot (`sync: false` sur Render), jamais dans le dépôt.

### 6. Activer et vérifier
- Laisser `EXTERNAL_CONNECTORS_ENABLED_BY_DEFAULT=false` par défaut ; après revue, appeler `setStatus(id, 'approved', motif)` pour le seul connecteur validé.
- Contrôler `GET /health` → `externalConnectors` (`enabledByDefault: false`, compteurs, `health.lastError` masqué) et les logs (aucune erreur, aucun secret).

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

Via le runtime bot :
```ts
const runtime = createConnectorRuntime(resolveConnectorRuntimeConfig(env));
runtime.registerConnector({ extensionId: 'vps-bridge', endpoint: 'https://vps.example.test/webhook', secret });
// Tant que le drapeau est false : statut draft, execute() → blocked.
runtime.setStatus('vps-bridge', 'approved', 'revue sécurité validée');
const result = await runtime.execute('vps-bridge', { event: 'server_check' });
```

## Architecture VPS sans second bot Discord
Un connecteur externe **n’est pas un second bot Discord** : le bot Nomite reste le seul processus connecté à la passerelle Discord, avec un seul token. Le VPS (ou l’API tierce) n’héberge qu’un récepteur HTTPS sans token Discord : il reçoit les appels sortants signés du bot, exécute sa logique métier et répond. Aucun événement Discord n’est envoyé directement au VPS par Discord.

```
Discord Gateway ──► Bot Nomite (processus unique, token Discord unique)
                         │  POST HTTPS JSON signé HMAC
                         ▼
                   VPS / API tierce (récepteur HTTP sans bot Discord)
                         │  réponse JSON signée HMAC
                         ▼
                   ConnectorRuntime (timeout, taille, disjoncteur)
```

### Exemple de payload
Requête sortante (en-têtes et corps) :
```http
POST /webhooks/nomite HTTP/1.1
Host: vps.example.test
content-type: application/json
x-nomite-extension: vps-bridge
x-nomite-timestamp: 1797867400
x-nomite-signature: sha256=<HMAC-SHA256(secret, "1797867400." + body)>

{"event":"server_check","extensionId":"vps-bridge","guildId":"123456789012345678","data":{"requestedBy":"ops","checks":["health"]}}
```
Réponse attendue (le corps exact affiché doit correspondre à la signature) :
```http
HTTP/1.1 200 OK
content-type: application/json
x-nomite-timestamp: 1797867400
x-nomite-signature: sha256=<HMAC-SHA256(secret, "1797867400." + body)>

{"ok":true,"result":{"status":"healthy","latencyMs":42}}
```
Le VPS vérifie `timestamp + "." + body` avec le secret partagé avant de traiter ; le bot vérifie de la même façon la réponse, rejette toute signature absente/expirée (tolérance 5 min), tout corps de plus de 64 Kio et tout dépassement de 5 s. Après 3 échecs consécutifs, le disjoncteur s’ouvre 30 s sans arrêter le bot. Le statut doit être `approved` après revue (jamais activé par défaut : `EXTERNAL_CONNECTORS_ENABLED_BY_DEFAULT=false` en production).

## Tests
- `packages/sdk/src/external-connector.test.ts` : blocage des statuts non approuvés, signature HMAC invalide rejetée, timeout → `provider_error`, réponse trop volumineuse, disjoncteur et masquage des secrets.
- `apps/bot/src/connector-runtime.test.ts` (V2-53) : drapeau désactivé par défaut et rétrogradation `approved` → `pending_review`, blocage sans appel réseau, entrées invalides, exécution approuvée avec en-têtes HMAC, signature invalide, taille bornée, timeout, disjoncteur + masquage `vhp_••••••••` + rétablissement.
