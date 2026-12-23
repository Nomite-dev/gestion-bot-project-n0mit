# V2-130 a V2-132 - Cablage runtime des moteurs 0.7.0 (0.7.1)

## But

Brancher les cinq moteurs livres en 0.7.0 (V2-124 a V2-128) sur le runtime existant,
sans toucher aux quatre fichiers coeurs (bots.ts, http.ts, packs.ts, packs3.ts),
sans nouvelle commande slash racine et sans migration.

## Lots

- 0.7.1-A (V2-130) : regles conditionnelles et macros staff.
  - automation-rules-wiring.ts : traduction des definitions message_create en regles
    conditionnelles, faits depuis un message Discord, dry-run sans action reelle,
    apercu Components V2 avec repli embed.
  - staff-macros-wiring.ts : registre par serveur amorce avec les macros d'exemple,
    validation avant enregistrement, rendu echappe et envoi V2 avec repli embed.
  - automation-center.ts : le centre expose rules et bindAutomationEvents observe
    les messages sans bloquer l'execution existante.
  - index.ts : automationCenter.rules branche sur bindAutomationEvents ; registre de
    macros initialise et compte expose dans /health.automations.
- 0.7.1-B (V2-131) : planificateur, reputation/boutique et self-check.
  - announcement-wiring.ts : permissions de salon, planificateur a memoire avec
    anti-doublon, apercu V2 avec repli embed.
  - reputation-wiring.ts : registre par serveur/membre, opt-in explicite, cooldowns,
    rachat de recompenses, gratifications et apercu masque.
  - module-selfcheck-wiring.ts : entrees construites depuis modules et rapport de
    sante bornes, snapshot compact pour /health.
  - index.ts : selfCheck expose dans /health, registre de reputation initialise.
- 0.7.1-C (V2-132) : durcissement non-regression et documentation.

## Invariants

- Aucune commande slash racine ajoutee.
- Aucune migration.
- Quatre fichiers coeurs intacts.
- Toute nouvelle vue passe par une EmbedSpec (v2Text borne a 4000) et
  sendSpecWithV2Fallback pour le repli embed.
- Tests Vitest d'integration dedies par lot.

## Non couvert

- Rendu visuel reel dans le client Discord et repli 50035 en production.
- Insertion des macros dans un bouton de ticket (necessiterait un point d'appel
  dans bots.ts, fichier coeur protege).
- Stockage persistant des annonces planifiees et declencheur periodique.
- Collecte reelle des permissions par module pour le self-check.
