# V2-19 — embed-studio branché sur les retours clés

## Objectif

Rendre le module `modules/embed-studio` réutilisable pour les retours clés du bot, sans nouvelle commande ni migration.

## Retours clés couverts

- **Rappel propriétaire** : `draftFromOwnerReminder` accepte le retour de `buildOwnerReminder` (titre, description, champs, `missing`, `ready`), choisit un ton vert/orange et fabrique un brouillon d'embed.
- **Tickets** : `draftFromTicket` accepte les données d'un ticket (sujet, demandeur, statut, rôle support, référence) et réutilise `cleanTicketSubject`, `ticketStatusLabel` et `ticketWelcomeText`.
- **Alertes /health** : `draftFromAlerts` accepte le tableau `alerts` ou le résumé `ServerHealthSummary`, avec un champ par alerte et un état vide explicite.

## Garde-fous

Tous les brouillons passent par `guardEmbed` (V2-18) : titre 256, description 4096, noms de champs 256, valeurs 1024, 25 champs maximum, total 6000 caractères, neutralisation des mentions de masse. Le chemin d'envoi du studio (`buildEmbed`) applique également `guardEmbed` avant de construire l'embed Discord.

## Non-régression

Les tests V2-19 vérifient school-rp 2.0.0, le quota RP, le masquage des licences, le résumé `/health` (alertes, digest, panneau) et les conversions embed-studio. Aucun fichier `.env`, aucune migration Prisma, aucune nouvelle commande.
