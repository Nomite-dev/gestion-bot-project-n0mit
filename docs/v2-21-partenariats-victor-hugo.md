# V2-21 — Intégration API Partenariats Victor Hugo (opt-in)

## Activation
L'intégration est **désactivée par défaut**. Elle ne démarre que si `VH_PARTNER_KEY` est présente (clé `vhp_…` fournie par Victor Hugo). La clé reste uniquement en variable d'environnement : aucun log, aucune réponse du panneau ne contient la valeur complète.

| Variable | Rôle |
|---|---|
| `VH_PARTNER_KEY` | clé API `vhp_…` (active le client et la boucle d'événements) |
| `VH_PARTNER_API_URL` | base URL optionnelle, défaut `https://api.ac-victorhugo.fr` |
| `VH_PARTNER_POLL_WAIT` | attente longue des événements, 0 à 50 s (défaut 25) |

## Module `packages/victor-hugo-partners`
Module TypeScript pur, sans dépendance à `@nomite/core`, importable côté serveur ou web.

- `VictorHugoPartnersClient` : `Authorization: Bearer vhp_…`, timeout/AbortController, erreurs typées `VhPartnerApiError` (`status`, `code`, `retryAfterSec`), message nettoyé de la clé.
- Routes couvertes : fiche `PUT|GET|DELETE /v1/partners/servers/{guild_id}`, `GET /v1/partners/lookup/{code}`, demandes `POST /v1/partners/requests`, `/requests/{id}/accept|refuse|cancel`, liens `/links/{id}/end`, `GET /v1/partners/links`, `GET /v1/partners/links/{id}`, événements `GET /v1/partners/events?after=&wait=`.
- `maskPartnerKey` renvoie toujours `vhp_••••••••` (jamais de suffixe).
- `neutralizeMassMentions` insère un zéro-largeur après `@` pour casser `@everyone` / `@here` (insensible à la casse).
- `sanitizePartnerEvent` applique la neutralisation à `link.peer.pub` (et `me.pub`) avant tout retour client ou traitement runtime.

## Runtime `apps/bot/src/partners-vh-runtime.ts`
- `VictorHugoPartnersRuntime` : fiche, demandes, liens, `pollOnce()`, boucle `start()/stop()`, état `status()`.
- Curseur `last_id` persistant dans `ModuleSettings` (`guildId='__partners__'`, `moduleId='victor-hugo'`, JSON `settings.lastId`) : **aucune migration Prisma**.
- `PartnerEventsProcessor` : trie par id, ignore les doublons `<= last_id`, n'avance le curseur qu'après traitement complet de chaque événement (un échec laisse le curseur au dernier événement réussi). Types suivis : `request`, `accepted`, `refused`, `cancelled`, `ended`.
- `accepted` alimente les liens actifs avec une pub déjà neutralisée ; `request` alimente les demandes en attente ; `refused`, `cancelled` et `ended` retirent l'entrée correspondante.

## Panneau intégré
`GET /api/panel-ops` expose `partners` : `configured`, `running`, `connected`, `keyMasked`, `lastId`, `eventsProcessed`, `duplicatesIgnored`, `byType`, `pendingRequests`, `activeLinks`, listes `links` / `requests`. La carte « Partenariats Victor Hugo » de la vue d'ensemble affiche l'état de connexion, la clé masquée, le curseur, les compteurs, les partenariats actifs et les demandes en attente.

## Écarts restants
- Aucune nouvelle commande ni action de panneau pour accepter/refuser/proposer : catalogue verrouillé à 437 commandes, opérations disponibles via le runtime/service.
- Pas de publication Discord automatique dans un salon « partenariats » (pas de salon dédié configuré) ; le hook `onEvent(event)` du runtime reçoit l'événement nettoyé pour brancher cet envoi ultérieurement.
- Aucun appel réel à `api.ac-victorhugo.fr` en CI : validation par tests avec fetch simulé ; clé de production requise pour le test live.
