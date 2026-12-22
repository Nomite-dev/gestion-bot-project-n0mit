# V2-92 - Execution bornee des propositions IA et memoire courte

## Perimetre

V2-92 ajoute deux briques ciblees a l assistant IA V2-91, sans reecriture globale et sans nouvelle commande slash ni migration Prisma.

1. **Execution bornee des propositions approuvees** : une proposition IA doit d abord etre validee par le staff avec confirmation explicite. L execution n est jamais automatique. Le nouvel executeur accepte uniquement une action sure allowlistee (reponse de ticket), recontrole les permissions de l approbateur et de la cible au moment de l execution, refuse proprement hors perimetre, et journalise chaque tentative ou refus dans l audit dedie sans contenu sensible ni secret.
2. **Memoire courte des mentions @bot** : memoire par fil ou salon, bornee par le `BoundedCache` existant (TTL 5 minutes, 500 entrees max, 8 messages max, 320 caracteres par message, 1600 caracteres de contexte), avec troncature et exclusion des secrets avant stockage et avant envoi au fournisseur.

## Routes et interface

- Nouvelle route admin : `POST /api/admin/ai/proposals/execute` avec session administrateur et jeton CSRF existants.
- Le panneau assistant IA ajoute un bouton **Executer** uniquement sur une proposition approuvee non encore executee, avec confirmation explicite.
- Le hook mention du bot utilise la memoire courte par `guildId:channelId` et n enregistre que les echanges reussis.
- `/health` expose seulement des compteurs bornes de memoire, jamais de contenu ni de secret.

## Garde-fous

- Aucune execution avant approbation staff explicite ; une proposition simplement approuvee reste `executed: false`.
- Re-controle strict de l approbateur (permission staff) et de la cible (ticket, salon, permission d envoi du bot).
- Refus explicites : `confirmation_required`, `invalid_state`, `missing_permission`, `missing_target_permission`, `action_not_allowed`, `already_executed`, `target_unavailable`.
- Audit dedie `admin.ai.proposal.execute` : identifiant de proposition, ticket, type d action, resultat et code, sans texte de reponse ni cle.
- Memoire : TTL, capacite, nombre de messages, taille de contexte et masquage des secrets (jetons, cles, licences, mots de passe).

## Compatibilite

- Commandes slash : **435 / 223 / 23**, inchangees.
- Migrations Prisma : **25 inchangees**, aucune nouvelle migration.
- Version publique : `0.3.28`.

## Preuve et limites

- **Verifie par tests Vitest** : execution uniquement apres approbation et confirmation, refus si permission perdue ou cible non autorisee, refus hors perimetre, audit sans secret, TTL/capacite/troncature/masquage memoire, route admin et panneau, compteurs slash et migrations.
- **Partiel** : branchement runtime de l envoi Discord et du controle de permission de salon cote bot, couvert par lecture de code et tests unitaires de la logique, pas par un serveur Discord live.
- **Non teste** : interaction manuelle reelle dans Discord et fournisseur IA externe live.
