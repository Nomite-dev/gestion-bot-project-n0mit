# V2-88 - Synchronisation Help et vue Admin Blacklist

Date : 2026-12-22. Version publique : **0.3.24**. Aucune nouvelle commande slash (435 / 223 / 23), aucune nouvelle migration Prisma (25 inchangees).

## Objectif

Synchroniser le panneau et la commande help avec les commandes renforcees V2-82 a V2-85, les menus contextuels V2-76, l autocompletion V2-77 et l extension Blacklist, puis ajouter une vue Blacklist dediee dans le panneau admin embarque.

## Help synchronise

- Rappel des menus contextuels V2-76 : dossier membre, avertir, signaler, supprimer et avertir, fiche membre, roles, infos et citation.
- Rappel de l autocompletion bornee V2-77 : 25 choix, 800 ms, sources roles, tags, sanctions, tickets, modules, suggestions et sondages.
- Commandes renforcees V2-82 a V2-85 : bannir, renvoyer, debannir, exclusion-temp, fin-exclusion, ticket-ajouter, ticket-retirer, ticket-renommer, purge/clean, annonce, prefixe, avertissements, automod-etat, antiraid-etat, sanctions-recentes, modpanel, mots-interdits, tickets-ouverts, close, boutique-ajouter, config, couleur-role, delchannel, partenariat, responsable, licence, licence-info, setup, bienvenue-test et giveaway.
- Extension Blacklist n0mit API : gratuite, activee par defaut, desactivable, hors quota ; documentation publique /blacklist-doc et bouton de lien dans le centre d aide et la vue Extensions.

## Vue Admin Blacklist

- Onglet Blacklist dedie dans le panneau embarque, charge apres app.js sans reecriture globale.
- File PENDING : motif, source, date, cible masquee et preuves images bornees a 5 vignettes, URLs HTTPS uniquement, referrerpolicy no-referrer et textes masques via maskText.
- Decisions : approbation APPROVED avec TTL 1 a 180 jours (defaut 30), rejet REJECTED, revocation REVOKED, ajout direct, whitelist avec exemption staff et TTL optionnel, revocation whitelist.
- Dry-run : case globale simule toutes les actions sans mutation ; le resultat est affiche sans exposer de secret.
- Garde-fous conserves : session admin, CSRF double-submit en en-tete X-CSRF-Token et cookie, rate-limit des POST, aucune cle API ni secret dans les reponses ou le script client.

## Tests

- apps/bot/src/v288-help-blacklist-admin.test.ts : coherence help, script panneau et preuves bornees, refus sans session / sans CSRF / mauvais CSRF, transitions PENDING vers APPROVED et REJECTED, revocation entree et whitelist, TTL 7 jours, dry-run sans mutation, blocage whitelist, compteurs 435 / 223 / 23 et 25 migrations.

## Verification

- **Verifie** : tests Vitest, typecheck et CI, 25 migrations inchangees, 435 / 223 / 23 inchanges.
- **Partiel** : le rendu reel des vignettes depend de la disponibilite HTTPS des preuves fournies par l API partenaire.
- **Non teste en live** : clic sur les boutons dans le navigateur de production ; le script et les routes sont couverts par tests serveur et analyse statique.
