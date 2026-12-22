# V2-87 - Blacklist n0mit API : onboarding et documentation partageable

## Objectif

Exposer Blacklist n0mit API comme extension proposee et fortement recommandee a l arrivee sur un serveur, avec un cadre documentaire complet pour les administrateurs et les partenaires. Aucun nouveau secret n est introduit et aucun secret existant n est expose.

## Onboarding et desactivation

- L extension blacklist-n0mit-api est declaree dans le catalogue integre en statut installed_default : installee par defaut, gratuite, hors quota Free et avec un handler interne reel.
- Le message d accueil serveur (setupEmbed) ajoute un quatrieme bloc Blacklist n0mit API (fortement recommande) avec le lien de documentation.
- Desactivation explicite : commande /extensions puis bouton Couper Blacklist, ou panneau admin section Extensions par serveur bouton Desactiver.
- Lorsque l extension est desactivee pour un serveur, le controle blacklist a l arrivee d un membre est ignore : les autres fonctions du bot restent inchangees.
- Repli si l API est absente : BLACKLIST_API_KEY et BLACKLIST_API_HMAC_SECRET non configurees donnent un mode repli normal, aucune erreur remontee, reponse neutre et aucune promesse de protection.
- Le socle V2-86 conserve enabledByDefault: false pour la protection d un serveur : l opt-in administrateur explicite reste requis avant toute sanction.

## Documentation

- Route publique partageable : /blacklist-doc (bot et panneau web), sans authentification car elle ne contient aucun secret.
- Version impression automatique : /blacklist-doc/print ; la page /blacklist-doc propose aussi un bouton Imprimer / Enregistrer en PDF et une mise en page @media print propre.
- Acces depuis le panneau : lien Documentation Blacklist sur le panneau bot (page de connexion et entete du tableau de bord) et section dediee dans le panneau web avec boutons Ouvrir la documentation et Version imprimable / PDF.
- Contenu complet : perimetre et separation des roles, onboarding et desactivation, regles de signalement avec preuves images, securite HMAC-SHA256 avec timestamp et nonce anti-replay, interdiction absolue d ajout direct par API, validation panel admin uniquement, TTL, whitelist, RGPD et checklist partenaire.
- Preuves images documentees : image/png, image/jpeg ou image/webp uniquement ; au moins 1 et 5 fichiers maximum ; 5 Mo par fichier et 15 Mo au total ; URL HTTPS publique de 2048 caracteres maximum, sans identifiants ni IP locale.
- Securite documentee : en-tetes x-blacklist-key, x-blacklist-timestamp, x-blacklist-nonce et x-blacklist-signature ; HMAC-SHA256 sur la chaine canonique ; tolerance de 5 minutes ; nonce unique conserve 10 minutes ; rate-limit 30 requetes par minute et par IP ; corps limite a 32 Ko ; refus 403 direct_management_forbidden; replay 409 ; reponses generiques et secrets jamais journalises.
- Validation admin uniquement : PENDING vers APPROVED ou REJECTED, ajout direct, revocation, whitelist, exemption staff, dry-run et opt-in via /api/blacklist/* avec session admin et CSRF.
- RGPD : minimisation, identifiants masques, TTL par defaut 30 jours et maximum 180 jours, droits d acces, rectification et effacement via le panneau ou la procedure RGPD du bot.
- Non-fuite de secrets : le rendu HTML est statique et ne lit aucune variable secrete ; seuls les noms de variables et des placeholders sont documentes. Les tests verifient l absence des valeurs sensibles dans la documentation, le message d accueil et les reponses.

## Tests et compatibilite

- Tests Vitest dedies : apps/bot/src/v287-blacklist-extension-doc.test.ts et apps/web/src/app/blacklist-doc/route.test.ts.
- Cas couverts : onboarding et recommandation, activation par defaut, desactivation persistante, repli API absente, acces public partageable, version impression/PDF, contenu documentaire complet, non-fuite de secrets, compteurs slash 435 / 223 / 23 inchanges et aucune nouvelle migration (25 inchangees).
- Aucune nouvelle commande slash et aucune migration Prisma : l etat persiste reste dans module_settings.
- Version publique : 0.3.23.
