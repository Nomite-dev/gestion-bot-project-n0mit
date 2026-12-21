# RGPD, rétention et droits des membres

## Périmètre
Le bot traite des identifiants Discord (guild, membre, rôle, salon) et les données fonctionnelles associées : modération, tickets, niveaux/XP, économie, suggestions, tags, tirages, sondages, automatisations et journaux bornés.

## Rétention planifiée
Un balayage tourne au démarrage puis toutes les 6 heures (RETENTION_INTERVAL_MS). Les durées par défaut sont définies dans apps/bot/src/data-retention.ts :

| Catégorie | Durée |
|---|---:|
| Journal du tableau de bord (BotEvent) | 30 jours |
| Reçus d'actions automatisées | 30 jours |
| Gains XP détaillés | 90 jours |
| Incidents anti-raid résolus | 90 jours |
| Journal d'audit | 180 jours |
| Tirages terminés/annulés | 180 jours |
| Sondages terminés/annulés | 180 jours |
| Événements de tickets | 365 jours |
| Transactions économiques | 365 jours |
| Sanctions archivées | 365 jours |

Le balayage supprime les lignes dépassées via des deleteMany par date. Les suppressions en cascade Prisma nettoient les notes de sanction, événements de ticket, actions anti-raid et écritures de ledger rattachées.

## Export d'un membre
Service : exportMemberData(store, { botId, guildId, userId }).
Route panneau : POST /api/gdpr/export, authentifiée par la session/admin et protégée par CSRF comme les autres POST. Corps JSON : botId, guildId, userId (snowflakes numériques).

L'export renvoie un JSON horodaté avec compteurs et données : sanctions, notes et recours de sanctions, tickets et événements, actions anti-raid ciblant le membre, XP/niveaux/récompenses, compte économique et écritures, transactions, tirages et sondages où le membre apparaît, suggestions, tags, automatisations créées et journal d'audit (borné à 1000 lignes).

## Suppression d'un membre
Service : deleteMemberData(store, { botId, guildId, userId }).
Route panneau : POST /api/gdpr/delete avec les mêmes identifiants et confirm = "SUPPRIMER".

Politique appliquée :
- suppression des sanctions, notes, tickets/événements du membre, XP, niveaux, inventaire, suggestions et tags qu'il a créés ;
- suppression des recours liés au membre et anonymisation des recours où il est réviseur, ainsi que des tickets qu'il avait pris en charge ;
- anonymisation des références résiduelles : modérateur de sanction, acteur de ticket, cible anti-raid, transaction, modérateur de suggestion, créateur d'automatisation et acteur du journal d'audit ;
- comptes économiques conservés pour l'intégrité comptable mais propriétaire remplacé par supprime:<id> ;
- tirages et sondages nettoyés en place (participations/voice retirées, hôte/auteur remplacé par membre-supprime).

## Départ ou suppression d'un serveur
Le handler GuildDelete appelle purgeGuildData(botId, guildId) : suppression de toutes les tables rattachées au serveur (tickets, événements de tickets, formulaires, sanctions, notes, recours, compteurs de dossiers, anti-raid, XP/niveaux, giveaways, sondages, reaction roles, suggestions, tags, économie et écritures, automatisations, état des extensions, réglages, notices d'onboarding). Les tables globales sans guildId (audit, reçus d'action, ledger) sont rattachées par identifiant ou supprimées en cascade.

## Pages publiques
GET /confidentialite (alias /privacy) et GET /conditions (alias /terms) servent des pages HTML statiques accessibles sans authentification, liées depuis /login et la commande /infos. Elles décrivent les données, finalités, durées, droits et conditions d'utilisation.

## Exploitation
Aucune migration supplémentaire n'est nécessaire : les tables et index existants suffisent. Les routes restent derrière l'authentification du panneau et le rate-limit POST existant.
