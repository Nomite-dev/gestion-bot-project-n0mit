# V2-86 - Socle Blacklist anti-raideurs opt-in

## Objectif

Livrer un socle de blacklist anti-raideurs strictement separe : l API externe soumet un signalement PENDING, le panneau admin seul valide, ajoute, revoque et gere les exemptions.

## Separation des roles

- API externe : POST /api/external/blacklist/reports uniquement, avec preuves images bornees.
- Panneau admin : GET /api/blacklist/state et POST /api/blacklist/* pour decision, ajout, revocation, whitelist et opt-in.
- Aucune route externe ne donne acces aux routes admin ou bot.

## Securite API

- Authentification dediee par cle X-Blacklist-Key.
- Signature HMAC-SHA256 sur methode, chemin, timestamp, nonce et SHA-256 du corps.
- Timestamp borne a 5 minutes et nonce anti-replay conserve 10 minutes.
- Rate-limit dedie 30 requetes par minute et par IP.
- Corps limite a 32 Ko, erreurs generiques, secrets absents des reponses et de /health.

## Preuves images

- MIME autorises : image/png, image/jpeg, image/webp.
- Taille maximale : 5 Mo par fichier et 15 Mo au total.
- Plafond : 5 fichiers. URL HTTPS publique obligatoire, 2048 caracteres maximum, sans identifiants ni IP locale.

## Decisions admin

- Signalement toujours cree en PENDING.
- Approbation ou rejet avec tracabilite, dry-run disponible, TTL par defaut 30 jours et maximum 180 jours.
- Ajout direct, revocation et whitelist avec exemption staff et expiration optionnelle.
- Une whitelist active bloque l ajout en blacklist.

## Bot opt-in et RGPD

- enabledByDefault: false : aucun serveur n est protege tant que l opt-in n est pas pose.
- Cache BoundedCache avec TTL 60 s et taille bornee, repli silencieux unavailable si lecture impossible.
- Champs minimaux : identifiant cible, motif, preuves, statut, dates et auteur de decision. Aucune donnee de profil Discord.
- Logs et /health exposes uniquement des compteurs et une cle masquee.

## Compatibilite

- Aucune nouvelle commande slash : compteurs 435 / 223 / 23 inchanges.
- Aucune migration Prisma : etat persiste dans module_settings, 25 migrations inchangees.
