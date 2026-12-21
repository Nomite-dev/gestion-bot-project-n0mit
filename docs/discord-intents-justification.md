# Justification des intents privilégiés Discord

Cette note fournit le texte à coller dans le formulaire de vérification Discord Developer Portal pour les deux intents privilégiés du bot n0mit GestionBot -Ext. Aucun secret ni jeton ne doit être joint à la demande.

## Server Members Intent

**Finalité** : recevoir les événements d'arrivée et de départ des membres afin de fournir les fonctions de bienvenue, d'autorôle et de détection anti-raid par serveur.

**Texte de justification (FR)** :

> Le bot de gestion communautaire utilise l'intent Server Members uniquement pour recevoir les événements d'arrivée et de départ des membres des serveurs où il a été invité. Ces événements alimentent le message d'accueil, l'attribution automatique d'un rôle configuré, le journal des départs et la détection anti-raid (arrivées massives anormales). Aucune donnée n'est revendue ni utilisée à des fins publicitaires. Seuls l'identifiant Discord, le nom du serveur et les réglages nécessaires sont traités, avec suppression sur demande et sur départ du serveur. L'intent est indispensable aux fonctionnalités ci-dessus et n'est pas utilisé pour surveiller l'activité hors des serveurs où le bot est installé.

**Text (EN)** :

> The community management bot uses the Server Members intent only to receive guild member join and leave events for servers where it is installed. These events power welcome messages, automatic role assignment, leave logs and anti-raid detection (unusual join bursts). Data is not sold or used for advertising. Only the Discord identifier, guild name and necessary settings are processed, with deletion on request and when the bot leaves the guild. The intent is required for these features and is not used to monitor activity outside the guilds where the bot is installed.

## Message Content Intent

**Finalité** : traiter les commandes à préfixe et les règles d'automod sur les messages des serveurs où le bot est invité.

**Texte de justification (FR)** :

> Le bot utilise l'intent Message Content pour exécuter les commandes à préfixe (par exemple !aide, !config) et appliquer les règles de modération automatique configurées par les administrateurs du serveur (mots interdits, liens, invitations, mentions excessives). Le contenu est analysé en temps réel uniquement dans les serveurs où le bot est installé et lorsque l'utilisateur envoie une commande ou un message devant être modéré. Le bot ne collecte pas les historiques de messages ni les salons non concernés, ne revend aucune donnée et n'utilise pas ce contenu pour la publicité ou l'entraînement de modèles. Les données de modération conservées sont limitées aux sanctions et métadonnées nécessaires au fonctionnement du serveur.

**Text (EN)** :

> The bot uses the Message Content intent to run prefix commands (such as !help or !config) and enforce the automatic moderation rules configured by guild administrators (blocked words, links, invites and excessive mentions). Content is processed in real time only in guilds where the bot is installed, when a user sends a command or a message subject to moderation. The bot does not collect message history or unrelated channels, does not sell data and does not use this content for advertising or model training. Stored moderation data is limited to sanctions and metadata required for guild operations.

## Vérification avant demande

- [ ] Les deux intents sont activés dans Developer Portal, onglet Bot.
- [ ] Le bot reste privé ou limité aux serveurs de test pendant la vérification.
- [ ] Aucun secret, token ou URL de webhook privé n'apparaît dans la demande.
- [ ] Les pages d'accueil et la politique de confidentialité décrivent les usages ci-dessus.
- [ ] Le texte de justification correspond aux fonctionnalités réellement activées.
