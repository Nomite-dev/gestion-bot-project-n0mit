# V2-89 - bannissements multi-serveurs dans le panneau admin

## Objectif
Piloter les bannissements sur tous les serveurs ou un bot Nomite est connecte, depuis le panneau admin embarque, sans nouvelle commande slash ni migration Prisma.

## Routes admin
- `GET /api/admin/bans` : liste paginee et filtrable (`page`, `pageSize` borne a 50, `q`, `guildId`, `botId`) des utilisateurs bannis, agregee par serveur connecte. Lecture bornee a 40 serveurs et 200 bannis par serveur, avec signalement des serveurs illisibles ou tronques.
- `POST /api/admin/bans/ban` : bannissement sur un serveur cible (`botId` + `guildId`) ou sur tous les serveurs (`allGuilds: true`). Motif borne a 300 caracteres, confirmation explicite `confirm: true` hors dry-run, reponse detaillee par serveur.
- `POST /api/admin/bans/unban` : debannissement meme contrat, avec gestion explicite du cas `not_banned`.

## Garde-fous
- Authentification admin existante et jeton CSRF double-submit sur les POST ; les actions destructrices exigent en plus une session admin valide.
- Controle de la permission Discord `BanMembers` (ou `Administrator`) et de la hierarchie avant bannissement : proprietaire, bot lui-meme et role superieur ou egal refuses.
- Aucun faux succes : seul le resultat effectif de l'appel Discord est renvoye. Un resultat multi-serveurs partiel est en HTTP 207 avec `ok: false`, `partial: true` et le detail par serveur.
- Journalisation dans `audit_logs` : actions `admin.guild.ban` et `admin.guild.unban`, acteur `panel-admin`, cible, serveur, resultat, code, motif borne et erreur assainie. Le dry-run n'ecrit rien et n'est pas audite.
- Masquage strict : aucun token Discord, cle API ou secret n'est renvoye, journalise ou expose dans le script client.

## Panneau admin
La vue **Bannissements** est ajoutee dans le SPA embarque via `MULTI_BAN_PANEL_JS` : filtres, pagination, formulaires bannir/debannir, confirmation explicite, dry-run, resultat par serveur et journal d'audit recent. Les onglets existants, dont Blacklist, restent inchanges.

Bilan migrations et commandes : 435 / 223 / 23 et 25 inchangees.

## Tests
Tests Vitest dedies dans `v289-multi-guild-bans.test.ts` :
- marqueurs de la vue et absence de secret ;
- motif borne, permission manquante, hierarchie, proprietaire, debannissement et `not_banned` ;
- serveur HTTP reel : refus sans auth, session obligatoire, refus CSRF, pagination/filtre, bannissement/debannissement, audit, resultat partiel 207 ;
- compteurs slash 435 / 223 / 23 et 25 migrations inchangees.

## Etat de verification
- Verifie : tests locaux/CI, typecheck, build web, migrations, deploiement Render et logs.
- Partiel : lecture reelle des bannis Discord selon permissions effectives des bots en production.
- Non teste : clic navigateur reel sur la vue et appels Discord live destructifs, couverts par faux serveur et faux guildes.
