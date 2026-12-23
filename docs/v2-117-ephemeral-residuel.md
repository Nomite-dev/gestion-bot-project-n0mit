# V2-117 : occurrences `ephemeral:` residuelles apres la vague Components V2

## Mesure

Inventaire des sources de production (`.ts` hors `*.test.ts` et `*.d.ts`, hors
`node_modules` et `dist`), comptage des occurrences de la cle `ephemeral:` :

- **223 occurrences** dans **26 fichiers** de production.
- **0 occurrence** dans les modules Components V2 dedies (`apps/bot/src/*-v2.ts`)
  et dans le socle `components-v2-compat.ts`.

| Fichier | Occurrences |
| --- | --- |
| `modules/tickets/src/index.ts` | 23 |
| `modules/suggestions/src/index.ts` | 22 |
| `modules/giveaways/src/index.ts` | 20 |
| `modules/sanctions/src/index.ts` | 20 |
| `modules/logs/src/index.ts` | 17 |
| `modules/school-rp/src/index.ts` | 16 |
| `modules/welcome/src/index.ts` | 11 |
| `modules/verification/src/index.ts` | 10 |
| `modules/embed-studio/src/index.ts` | 9 |
| `modules/rappels/src/index.ts` | 9 |
| `modules/roles/src/index.ts` | 9 |
| `modules/starboard/src/index.ts` | 7 |
| `modules/vocal-temp/src/index.ts` | 7 |
| `modules/sondages/src/index.ts` | 6 |
| `apps/bot/src/context-menu-actions.ts` | 5 |
| `apps/bot/src/context-menus.ts` | 5 |
| `modules/antiraid/src/index.ts` | 4 |
| `modules/automod/src/index.ts` | 4 |
| `apps/bot/src/partners-notices.ts` | 4 |
| `apps/bot/src/context-menu-runtime.ts` | 3 |
| `apps/bot/src/help-router.ts` | 3 |
| `apps/bot/src/help-interactions.ts` | 2 |
| `apps/bot/src/manager.ts` | 2 |
| `modules/niveau/src/index.ts` | 2 |
| `modules/ping/src/index.ts` | 2 |
| `apps/bot/src/partners-interactions.ts` | 1 |
| **Total** | **223** |

## Pourquoi ces occurrences ne sont pas un reste de migration V2

`ephemeral` est un **drapeau de visibilite de reponse d interaction** Discord
(`InteractionReplyOptions.ephemeral`), pas un mecanisme de rendu. Components V2
remplace le couple `content` + `embeds` par un conteneur de composants ; il ne
supprime ni la notion de reponse privee, ni le besoin d'un accusé prive pour
l'auteur d'une commande (confirmation de sanction, de rappel, de ticket, de
sondage, reponse d'un menu contextuel).

Les messages Components V2 du bot continuent d'utiliser ce drapeau quand la
reponse doit rester privee : c'est le meme canal, seule la charge utile change.
Convertir ces 223 sites reviendrait donc a changer une API de visibilite sans
aucun gain de rendu, dans 18 modules et 8 fichiers du coeur.

## Decision

Pas de reecriture globale. Une **garde anti-derive** est ajoutee
(`v2117-ephemeral-inventory.test.ts`) :

- le total des occurrences de production ne peut pas depasser **223** (plafond,
  toute baisse est acceptee) ;
- tout fichier portant la cle doit figurer dans la liste ci-dessus, ce qui
  interdit l'apparition d'un nouveau site `ephemeral:` non documente ;
- les modules `*-v2.ts` et `components-v2-compat.ts` restent a **0 occurrence**.

## Non couvert

- rendu visuel reel dans Discord (aucune verification d'affichage en conditions
  reelles dans cette vague) ;
- migration vers `flags: MessageFlags.Ephemeral` : equivalence fonctionnelle mais
  sans valeur de rendu, non planifiee ;
- comportement des interactions differees (`deferReply({ ephemeral })`), qui suit
  les memes regles et n'est pas compte separement ici.
