# V2-90 - gestion et depannage des salons et roles dans le panneau admin

## Objectif
Consulter, configurer et modifier les salons et les roles des serveurs ou un bot Nomite est connecte, depuis le panneau admin embarque, avec des garde-fous stricts, sans nouvelle commande slash ni migration Prisma.

## Routes admin
- `GET /api/admin/guild` : vue d ensemble (serveurs connectes avec droits de gestion, bornes 100 / 1024 / 21600 / 250 / 0xFFFFFF, liste blanche des permissions pilotables, journal d audit recent).
- `GET /api/admin/guild/channels?botId=&guildId=` : liste bornee a 200 salons (nom, type, categorie, position, sujet tronque a 160 caracteres, slowmode, NSFW, modifiable ou non).
- `GET /api/admin/guild/roles?botId=&guildId=` : liste bornee a 100 roles (nom, couleur et code hex, position, gere par integration, @everyone, permissions, modifiable ou non).
- `POST /api/admin/guild/channels/update` : modification d un salon texte ou annonces (nom, sujet, slowmode).
- `POST /api/admin/guild/roles/create` : creation d un role (nom, couleur, position, permissions explicites).
- `POST /api/admin/guild/roles/update` : modification d un role existant (nom, couleur, position, permissions explicites).

## Garde-fous
- Authentification admin existante, session admin obligatoire sur chaque POST salons/roles et jeton CSRF double-submit. Sans session : 403 ; sans CSRF ou mauvais CSRF : 403.
- Confirmation explicite `confirm: true` hors dry-run, sinon 400 `confirmation_required` et aucune ecriture Discord.
- Permissions Discord : `ManageChannels` ou `Administrator` pour les salons, `ManageRoles` ou `Administrator` pour les roles. Sinon 403 `missing_permission`, sans appel Discord.
- Hierarchie : role cible strictement sous le role le plus haut du bot, position demandee strictement sous ce plafond, `@everyone` refuse, role gere par une integration refuse. Un salon de type non texte/annonces est refuse (`unsupported_channel_type`).
- Bornes strictes refusees hors limite : nom 1 a 100 caracteres, sujet 1024 caracteres, slowmode entier 0 a 21600 secondes, nom de role 1 a 100, position entiere 0 a 250, couleur 0 a 16777215 ou hexadecimal `#rrggbb`.
- Permissions explicites : liste blanche de 32 permissions sans `Administrator` ni `ManageGuild` ; toute permission hors liste est refusee (`invalid_permission`). Sur un role existant, seules les permissions de la liste blanche sont pilotees : les autres permissions deja accordees ne sont jamais retirees silencieusement.
- Aucun faux succes : seul le resultat effectif de l appel Discord est renvoye ; les erreurs Discord sont mappees (50013, 50001, 10003, 10011, 50035). Un dry-run n ecrit rien, n appelle pas Discord et n est pas audite. Sans changement, aucun appel n est fait et la reponse indique `changed: false`.
- Journalisation `audit_logs` : actions `admin.guild.channel.update`, `admin.guild.role.create` et `admin.guild.role.update`, acteur `panel-admin`, cible, serveur, resultat (`succeeded`, `noop`, `refused`, `failed`), code, champs modifies et erreur assainie.
- Masquage strict : aucun token Discord, cle API ou secret n est renvoye, journalise ou present dans le script client.

## Panneau admin
La vue **Salons et roles** est ajoutee dans le SPA embarque via `GUILD_ADMIN_PANEL_JS` : selection du serveur, chargement des salons et des roles, tableau des salons avec editeur (nom, sujet, slowmode), tableau des roles avec editeur (nom, couleur, position, cases de permissions explicites), formulaire de creation de role, dry-run, confirmation explicite avant chaque modification et journal d audit recent. Les onglets existants, dont Bannissements et Blacklist, restent inchanges.

Bilan migrations et commandes : 435 / 223 / 23 et 25 inchangees.

## Tests
Tests Vitest dedies dans `v290-guild-admin.test.ts` :
- marqueurs de la vue, liste blanche sans Administrator, absence de secret et de stockage local ;
- bornes nom/sujet/slowmode/couleur/position, permission manquante, hierarchie, @everyone, role gere, mauvais type de salon, permission explicite refusee ;
- serveur HTTP reel : refus sans auth, session obligatoire, refus CSRF, lecture salons/roles, dry-run sans audit, confirmation obligatoire, modification salon, refus permissions avec audit, creation et modification de role, audit de chaque resultat ;
- compteurs slash 435 / 223 / 23, 25 migrations et version 0.3.26 inchangees.

## Etat de verification
- Verifie : tests locaux/CI, typecheck, build web, migrations, deploiement Render et logs.
- Partiel : lecture et ecriture reelles Discord selon les permissions effectives des bots en production.
- Non teste : clic navigateur reel sur la vue et appels Discord live, couverts par faux serveur et faux guildes.
