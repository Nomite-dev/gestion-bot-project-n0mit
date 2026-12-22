# V2-76 - menus contextuels et actions de moderation

- Version publique : 0.3.12. Aucune nouvelle commande slash : **435 / 223 / 23** inchangees. Aucune migration Prisma : 25 migrations inchangees.
- Huit menus contextuels enregistres : 4 menus membre et 4 menus message, sous les limites Discord separees de 5 et 5 par application.
- Nouveaux menus : Dossier membre, Avertir, Signaler le message, Supprimer et avertir. Les menus existants Fiche membre, Roles du membre, Infos message et Citer le message restent en lecture.
- Controles : permission Moderer les membres, permission Gerer les messages pour la suppression, hierarchie stricte auteur/cible, refus du proprietaire du serveur, des bots et de l'auto-ciblage.
- Traces : lecture bornee du dossier hors sanctions revoquees, avertissement au casier avec raison fixe du menu, signalement dans auditLog et dans le salon de journalisation configure.
- Aucune reecriture globale de bots.ts, http.ts, packs.ts ou packs3.ts ; seuls les points d'entree des menus contextuels sont branches.

## Ecarts non testes
- Aucun clic reel sur un menu contextuel Discord en production ni recette client mobile/desktop.
- Les reponses sont verifiees par faux contexte d'interaction et par le typecheck, pas par un serveur Discord connecte.
- Les ecritures reelles Prisma et l'envoi au salon de journal sont couverts par des ports simules et par la CI, pas par une base de production modifiee.
- Le multi-process et la coherence des menus entre shards ne sont pas exerces au-dela des tests unitaires existants.
