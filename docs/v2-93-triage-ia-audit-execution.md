# V2-93 - Triage IA prive a l ouverture et audit detaille des executions

## Perimetre

V2-93 complete l assistant IA V2-91/V2-92 avec deux ajouts cibles, sans reecriture globale, sans nouvelle commande slash et sans migration Prisma.

1. **Triage IA prive a l ouverture d un ticket** : hook opt-in par serveur (desactive par defaut et sans cle API), qui genere un resume et un triage destines au staff avec historique borne (5 tickets recents), detection de doublons plafonnee, messages tronques, filtrage anti-injection basique et masquage des secrets. En cas d erreur ou de timeout, repli silencieux : l ouverture du ticket n est jamais bloquee. Le resultat n est jamais publie dans le salon du demandeur : il est stocke pour la vue admin staff et, si un salon transcript staff est configure, envoye uniquement dans ce salon avec mentions desactivees.
2. **Audit detaille des executions de propositions IA approuvees** : chaque tentative produit un resultat explicite `EXECUTED`, `DENIED` ou `FAILED` avec code et motif borne (160 caracteres max), sans cle, sans texte d action ni contenu sensible. Une action refusee ou echouee n est jamais presentee comme executee. Le journal est borne (200 entrees, TTL 24 h).

## Routes et interface

- `GET /api/admin/ai` expose aussi les derniers resultats d execution et les triages prives recents.
- `GET /api/admin/ai/proposals` renvoie les propositions et leur journal d execution filtre.
- Nouvelle route admin `GET /api/admin/ai/executions` avec filtres `botId`, `guildId`, `proposalId`.
- Nouvelle route admin `GET /api/admin/ai/tickets/open-triages` avec filtres `botId`, `guildId`, `ticketId`.
- La configuration `POST /api/admin/ai/config` accepte le booleen opt-in `ticketTriageOnOpen` (defaut `false`).
- La vue Assistant IA du panneau admin affiche l option opt-in, les triages prives et l audit `EXECUTED / DENIED / FAILED` avec motif borne.

## Garde-fous

- Aucun appel IA si l option `ticketTriageOnOpen` est absente ou fausse, si l assistant est desactive, si la cle est absente ou si le quota/limiteur refuse.
- Aucune execution automatique : le triage produit seulement une synthese privee ; les actions proposees restent soumises a approbation et confirmation staff explicite.
- Anti-injection basique : neutralisation des instructions de type `ignore previous instructions`, roles simules, fences et mentions `@everyone/@here` dans le contexte envoye au fournisseur.
- Secrets masques avant appel et avant stockage/affichage (jetons, cles, licences, mots de passe, Bearer).
- Timeout fournisseur et erreurs capturees : retour silencieux, aucun message public, aucune exception propagee a l ouverture du ticket.
- Audit : motif issu d une table de raisons bornees, jamais le texte de la reponse IA ni un secret.

## Compatibilite

- Commandes slash : **435 / 223 / 23**, inchangees.
- Migrations Prisma : **25 inchangees**, aucune nouvelle migration.
- Version publique : `0.3.29`.

## Preuve

| Element | Statut | Preuve |
| --- | --- | --- |
| Triage opt-in desactive par defaut sans cle API | Verifie | Tests Vitest dedies V2-93 |
| Borne historique/doublons/messages et anti-injection | Verifie | Tests Vitest dedies V2-93 |
| Repli silencieux erreur/timeout sans bloquer le ticket | Verifie | Tests Vitest dedies V2-93 |
| Resultats EXECUTED / DENIED / FAILED et motif borne | Verifie | Tests Vitest dedies V2-93 |
| Aucune cle ni contenu sensible dans audit et panneau | Verifie | Tests Vitest dedies V2-93 |
| Routes admin et panneau #ia enrichis | Verifie | Tests Vitest dedies V2-93 |
| Slash 435 / 223 / 23 et 25 migrations inchangees | Verifie | Tests Vitest dedies V2-93 |
| Envoi Discord reel dans le salon staff et interaction live | Partiel | Code relu et logique testee, pas de serveur Discord live |
| Fournisseur IA externe reel | Non teste | Fetch simule dans les tests |

