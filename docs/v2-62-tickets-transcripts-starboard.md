# V2-62 — Transcripts de tickets, prise en charge, starboard et correctif /verification

## 1. Correctif de collision slash

- Le module `verification` exposait une commande `/verification`, déjà déclarée par le bot historique : le chargeur ignorait la commande du module (avertissement « Commande de module ignorée »).
- La commande du module devient **`/verification-arrivee`** via la constante partagée `VERIFICATION_COMMAND_NAME` (`modules/verification/src/core.ts`), sans modifier `packs.ts` ni les alias existants.
- Version du module : `1.0.1`. Test dédié : format du nom et non-collision avec `verification`.

## 2. Tickets — transcripts et conservation RGPD

- Nouveau `modules/tickets/src/transcript.ts` : transcript texte trié chronologiquement, limité à **100 messages** et **20 000 caractères**, nettoyage des caractères de contrôle et masquage des secrets via `redactSecrets` de `@nomite/core`.
- Rétention bornée **1 à 90 jours** (défaut 30) avec date d’expiration calculée `expiresAt`.
- Persistance dédiée `TicketTranscript` (table `ticket_transcripts`, migration `20261221200000_v2_62_ticket_transcripts`), liée au ticket avec suppression en cascade.
- À la fermeture (`/tickets fermer`), le transcript est généré, enregistré, envoyé en pièce jointe `.txt` dans le salon configuré (`transcriptChannelId`) ou à défaut le salon du ticket, puis un événement `transcript_created` est ajouté au journal du ticket. Les échecs d’envoi n’empêchent pas la fermeture.
- Configuration : `/tickets configurer option:transcript salon:#salon` et `option:retention-jours jours:30` ; `/tickets statut` affiche les deux réglages.
- Purge planifiée toutes les **6 heures** des transcripts expirés, en complément de la politique RGPD.

## 3. Tickets — prise en charge et libération

- Champs `claimedById` / `claimedAt` sur `Ticket`, événements `claimed` et `released`.
- Commandes `/tickets prendre` et `/tickets liberer` réservées au staff (permission Gérer les salons ou rôle de support) ; un gestionnaire peut réattribuer un ticket déjà pris.
- Codes métier explicites : `not_found`, `already_claimed`, `not_claimed`, `not_owner`.

## 4. Cœur communautaire — module isolé starboard

- Nouveau workspace `modules/starboard` (`@nomite/module-starboard`, version `1.0.0`), auto-découvert via `modules/*`, sans modification du Dockerfile.
- Seuil 1 à 20 étoiles (défaut 3), emoji configurable (défaut ⭐), salon dédié, 300 entrées maximum.
- Anti-farm : exclusion des bots et de l’auteur, unicité par compte, pseudo-étoiles des salons starboard ignorées.
- Réactions `messageReactionAdd` / `messageReactionRemove` : publication, mise à jour et retrait automatique sous le seuil.
- Commandes : `/starboard configurer`, `/starboard statut`, `/starboard desactiver`, `/starboard supprimer`. Réservées à Gérer le serveur.
- Tests Vitest dédiés dans `modules/starboard/src/starboard.test.ts`.

## 5. RGPD et rétention

- `data-retention.ts` : `ticketTranscripts: 30` jours.
- `gdpr.ts` : export et suppression des transcripts par membre ou par serveur, purge ciblée sur `expiresAt` lors du balayage de rétention.
- `gdpr.test.ts` : listes de tables et totaux mis à jour (12 tables de rétention, total 78).

## 6. Validation attendue

- CI : typecheck, Vitest, 25 migrations, démarrage à blanc et build web.
- Après déploiement : `/health` doit exposer la version `0.2.8` et les modules `verification 1.0.1`, `support-tickets 1.1.0`, `starboard 1.0.0`.
- Les logs ne doivent plus contenir l’avertissement de commande de module ignorée pour `verification`.
- Recette Discord réelle (réactions starboard, fermeture avec pièce jointe, prise en charge) non exécutée en CI.
