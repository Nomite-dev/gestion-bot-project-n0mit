# V2-121 — Exports d'audit masqués et digests staff dédupliqués (0.6.0-C)

## Constat

Les exports de diagnostics existants (`diagnostics-export.ts`) servent au support technique :
ils contiennent des identifiants Discord utiles au débogage. Aucun export d'audit n'est prévu
pour être transmis hors du serveur (modération, tickets, passation), et rien n'empêche un digest
staff de répéter la même alerte toutes les heures.

## Livré

| Élément | Rôle |
|---|---|
| `apps/bot/src/audit-export-pack.ts` | Export JSON et CSV anonymisé, pseudonymisation stable, nettoyage des textes |
| `apps/bot/src/audit-export-pack.test.ts` | 6 tests : pseudonymes, nettoyage, tri, CSV, JSON |
| `apps/bot/src/digest-dedup.ts` | Filtre anti-spam (déjà envoyé, doublon, hors fenêtre, limite) et vue V2 du digest |
| `apps/bot/src/digest-dedup.test.ts` | 7 tests : déduplication, plafond, payload V2 strict, digest vide, troncature |

## Export d'audit

- **Pseudonymisation** : chaque identifiant devient `ref_xxxxxxxxxx`, dérivé d'un sel fourni
  par l'appelant. Le même identifiant garde le même pseudonyme dans un export donné, ce qui
  permet de compter sans réidentifier.
- **Nettoyage** : mentions, courriels, identifiants numériques et chaînes ressemblant à un jeton
  sont remplacés avant sérialisation ; les notes peuvent être retirées entièrement.
- **Formats** : CSV à en-tête fixe (`id,at,module,action,acteur,cible,note`) avec échappement
  des séparateurs, et JSON stable indenté.

## Digest staff

- **Fenêtre** : 6 h par défaut, 5 entrées au maximum.
- **Déduplication** : une clé déjà envoyée (`deja_envoye`), un doublon dans le lot
  (`doublon`), une entrée trop ancienne (`hors_fenetre`) ou un excédent (`limite`) sont
  écartés et listés, jamais silencieusement supprimés.
- **Components V2** : texte borné à 4 000 caractères, payload via `buildSpecV2Payload`
  (`flags: IsComponentsV2`, sans `content` ni `embeds`), embed de repli construit à côté.

## Périmètre non modifié

- Aucune commande slash : **435 / 223 / 23** inchangés.
- Aucune migration : **25**.
- `bots.ts`, `http.ts`, `packs.ts`, `packs3.ts` intacts ; aucun secret stocké.

## Non couvert

- Aucune surface Discord ni route web n'appelle encore ces fonctions : les modules sont purs
  et testés, prêts à être branchés.
- Le sel de pseudonymisation devra venir d'un secret d'exécution, jamais du dépôt.
