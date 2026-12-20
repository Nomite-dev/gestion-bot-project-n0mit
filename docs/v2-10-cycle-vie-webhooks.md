# Cycle de vie des extensions et webhooks sortants (V2-10)

## Cycle de vie (`ExtensionLifecycleManager`)
- **Installation** : manifeste validé strictement (`validateExtensionManifestStrict`), identifiant unique, état `installed` puis activation explicite (`activate`) → `active`.
- **Mise à jour** : version strictement supérieure, même majeure, identifiant inchangé ; `previousVersion` conservé ; l'état (actif ou désactivé) est préservé.
- **Désactivation** : `deactivate(id, raison)` passe en `disabled` sans supprimer l'extension ; `markFailed` passe en `failed` (réactivation refusée) ; `canLoad(id)` n'autorise que `active`.

## Webhooks sortants (`OutboundWebhookDispatcher`)
- **Signature** : HMAC-SHA256 sur `timestamp + '.' + body`, en-tête `x-nomite-signature: sha256=…`, horodatage `x-nomite-timestamp`. `verifyWebhookSignature` compare en temps constant et applique une tolérance anti-rejeu optionnelle.
- **Quarantaine** : politique `DEFAULT_QUARANTINE_POLICY` (événements connus, taille max 64 Ko, secret requis, cibles privées/locales interdites) + vérification de l'abonnement du point de terminaison ; tout refus est tracé sans appel réseau.
- **Retry** : jusqu'à `maxRetries` tentatives supplémentaires (3 par défaut), backoff exponentiel `retryDelayMs`, échec propre avec code HTTP ou erreur.
- **Déduplication** : clé `endpointId:eventId` ; un second envoi renvoie `duplicate` sans nouvel appel réseau.
