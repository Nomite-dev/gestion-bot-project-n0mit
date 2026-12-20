# Recette de non-régression V1.1

## Automatisé (CI)
- Vitest transversale : multi-bot, multi-serveur, idempotence, reprise après redémarrage, confirmation de configuration, observabilité sans secrets.
- Migrations Prisma appliquées sur une base vide et démarrage à blanc du bot.

## Checklist live Discord (à exécuter manuellement)
- [ ] `/rolemenu` : publication, sélection de rôle, retrait et persistance après redémarrage.
- [ ] Sanctions : avertissement, exclusion temporaire, bannissement, dossier et notes, statut visible dans le panel.
- [ ] AntiRaid : incident créé, action idempotente, reprise sans double sanction, alerte visible.
- [ ] Tickets : ouverture idempotente, formulaire, fermeture, suppression de salon et réconciliation au démarrage.
- [ ] Giveaways : lancement, annulation, clôture après redémarrage, erreur Discord journalisée.
- [ ] Sondages : création, résultats, clôture persistante après redémarrage.
- [ ] Niveaux : XP avec cooldown/plafond, récompense de rôle unique, reprise sans doublon.
- [ ] Configuration : prévisualisation, validation, confirmation puis mutation.

Statut au 20/12/2026 : parcours automatisé couvert en CI ; checklist live Discord non exécutée depuis le bot (nécessite les interactions Discord réelles).
