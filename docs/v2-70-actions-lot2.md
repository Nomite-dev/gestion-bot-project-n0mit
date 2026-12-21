# V2-70 — deuxième lot de vérification des commandes à action réelle et hygiène

## Objectif

Étendre la vérification et la documentation des commandes historiquement classées « action à vérifier » dans `docs/audit-commandes.md` avec un deuxième lot ciblé de huit commandes, sans créer de nouvelle commande slash. Ce lot vérifie aussi explicitement l’absence de régression UTF-8 et de collision d’alias.

## Commandes à action réelle — deuxième lot vérifié

Chaque commande est confirmée par lecture du handler et par un test Vitest dédié avec faux contexte Discord, sans effet réel en CI.

| Commande canonique | Alias historique | Action réelle vérifiée | Permission portée |
|---|---|---|---|
| `unmute` | `demute` | `member.timeout(null, 'Fin du mode muet')` ; refuse un membre absent | Modérer les membres |
| `embed` | — | `channel.send({ embeds: [...] })` depuis le titre et le texte fournis | Gérer les messages |
| `sondage` | `poll` | `channel.send` de l’embed puis réactions `👍` et `👎` | Gérer les messages |
| `rolecolor` | `couleur-role` | Validation hexadécimale puis `role.setColor` avec couleur normalisée | Gérer les rôles |
| `renamerole` | `renommer-role` | `role.setName` avec nouveau nom et raison | Gérer les rôles |
| `delrole` | `supprimer-role` | `role.delete` avec raison de suppression | Gérer les rôles |
| `temprole` | `role-temporaire` | `member.roles.add`, puis `addTempRole` pour le retrait automatique, avec durée bornée à 525 600 minutes | Gérer les rôles |
| `banlist` | — | `guild.bans.fetch` puis affichage plafonné à 25 lignes | Bannir des membres |

Les alias `couleur-role`, `renommer-role`, `supprimer-role` et `role-temporaire` ne créent pas de handler concurrent : le registre les résout vers leur commande canonique unique. Aucune nouvelle commande slash n’est ajoutée ; le plan reste à 435 disponibles, 223 uniques et 23 ignorées.

## Hygiène §12 / §16

- Aucun motif de mojibake UTF-8 n’est présent dans les fichiers touchés par ce lot ; les accents français restent corrects.
- Le registre conserve `duplicates`, `invalid` et `aliasConflicts` vides ; chaque alias vérifié reste masqué et pointe vers un seul handler canonique.
- Le test de stabilité slash confirme les compteurs 435 / 223 / 23 et la limite de 25 sous-commandes par groupe.

## Tests

- `apps/bot/src/v270-actions-lot2.test.ts` : permissions, alias, appels Discord simulés et bornes sur les huit commandes ciblées.
- `apps/bot/src/v270-hygiene-slash.test.ts` : absence de mojibake sur les fichiers touchés, absence de collision d’alias, stabilité du plan slash.

Le banc d’essai historique classait 37 entrées en « action à vérifier ». Après le sous-ensemble V2-69 (6 commandes) et ce deuxième lot (8 commandes canoniques, couvrant aussi trois alias historiques), les entrées restantes demeurent à confirmer sur un serveur de test réel ; aucun effet Discord réel n’est exécuté en CI.
