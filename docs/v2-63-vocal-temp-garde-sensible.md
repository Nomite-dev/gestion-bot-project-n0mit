# V2-63 — Salons vocaux temporaires et garde ciblée AntiRaid

## 1. §11 Fonctions utiles — module isolé `vocal-temp`

- Nouveau workspace `modules/vocal-temp` (`@nomite/module-vocal-temp`, version `1.0.0`), auto-découvert par le chargeur de modules.
- **Rejoindre pour créer** : quand un membre rejoint le salon vocal hub configuré, un salon vocal temporaire est créé à son nom, puis il y est déplacé. Les bots et les membres ayant déjà un salon actif sont ignorés.
- **Suppression automatique** : un salon vide est supprimé après **60 secondes** de grâce ; un salon expirant au-delà de **12 heures** est supprimé même occupé ; au maximum **50 salons** suivis.
- **Garde-fou d’état** : les états actifs sont bornés et persistés dans les réglages du module, réconciliés au démarrage et toutes les 60 secondes ; les salons disparus sont oubliés, les entrées orphelines retirées et l’événement de suppression de salon nettoie l’état.
- **Configuration** : `/vocal-temp configurer salon:#vocal-hub [categorie] [modele:"Salon de {user}"] [limite:0-99]`, `/vocal-temp statut`, `/vocal-temp desactiver`, `/vocal-temp nettoyer`. Réservé à Gérer le serveur.
- Aucun changement de schéma Prisma, aucune migration supplémentaire.

## 2. §6 Anti-saccage ciblé — garde sensible AntiRaid

- Nouvelles fonctions pures dans le module AntiRaid : classification des événements d’audit sensibles et sélection des rôles dangereux retirables.
- **Événements surveillés** : création et modification de webhooks, création/modification de rôles avec ajout de permission dangereuse, modification de salon ajoutant un overwrite avec permission dangereuse.
- **Permissions dangereuses** : Administrateur, Gérer le serveur, Gérer les rôles, Gérer les webhooks, Gérer les salons, Bannir des membres, Expulser des membres.
- **Liste blanche** : réutilise la liste de confiance existante (`/antiraid confiance`), ainsi que le propriétaire et le bot lui-même.
- **Modes** : `alerte` (alerte seule) ou `securise` (retrait des rôles dangereux de l’auteur). La garde est **désactivable** (`guardEnabled: false` par défaut) et respecte le mode simulation global (`dryRun`).
- **Rôles ciblés** : détection automatique par permissions dangereuses, ou liste explicite via `/antiraid garde role:@Role` (ajout, ou `retirer:oui` pour retirer). Les rôles gérés et les rôles au-dessus du bot sont exclus.
- **Commande** : `/antiraid garde actif:oui|non [mode:alerte|securise] [role:@Role] [retirer:oui|non]` ; le statut AntiRaid affiche l’état de la garde et les rôles ciblés.
- Alerte diffusée via le routage des journaux de modération et inscrite dans les événements du bot ; version du module AntiRaid : `1.3.0`.

## 3. Validation et limites

- Tests Vitest dédiés : salons vocaux (modèle de nom, autorisations de création, occupation, suppression, réconciliation et borne) et garde ciblée (permissions, webhooks, rôles, overwrites, sélection des rôles).
- Non testé en CI : recette Discord réelle (création/déplacement vocal, suppression effective après 60 s, réception des événements d’audit et retrait réel des rôles selon la hiérarchie).
- La garde ciblée dépend de la permission « Voir les logs du serveur » pour lire les logs d’audit.
