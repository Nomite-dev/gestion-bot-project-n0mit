# V2-112 - Vues tickets et extensions en Components V2

## Objectif

Migrer les vues tickets (panneaux, tickets ouverts, ticket ouvert, modmail,
transcript annonce a la fermeture) et les reponses des commandes d'extension
vers Components V2, avec repli embed garanti et sans toucher aux compteurs,
aux migrations ni aux boutons existants.

## Socle reutilise

- `components-v2-compat.ts` : Container type 17 + TextDisplay type 10,
  `flags: IsComponentsV2`, troncature bornee a 4000 caracteres (suffixe `…`).
  Le flag reste confine a ce module.
- `components-v2-response.ts` : `sendSpecWithV2Fallback` envoie le rendu V2,
  puis replie sur le panneau ou l'embed historique si le client ne supporte
  pas V2 (`incompatible`) ou si Discord refuse le payload (`refuse`, 50035).
- `app-emoji-views.ts` : 12 emojis applicatifs (Lucide) via `appEmoji`,
  avec repli unicode ; synchronisation idempotente inchangee.
- `embed-charter.ts` : domaines `tickets` (0x0891b2) et `administration`
  pour les couleurs et pictogrammes de conteneur.

## Nouveau module `tickets-v2.ts`

| Export | Vue couverte |
|---|---|
| `buildTicketsPanelV2Text` | `ticket`, `tickets-ouverts`, `aide-tickets` (panneaux structurels) |
| `buildOpenTicketsV2Text` | liste des tickets ouverts (15 lignes maximum) |
| `buildTicketOpenedV2Text` | panneau d'accueil du salon prive cree par `ticket` |
| `buildModmailV2Text` | aide modmail (messages prives rediriges vers les tickets) |
| `buildExtensionReplyV2Text` | reponses des commandes d'extension (succes et erreur) |
| `sendTicketOpenedPanelWithV2Fallback` | envoi V2 du panneau ticket ouvert, repli panel-kit avec les memes boutons |
| `maskTicketText`, `maskTicketId` | masquage ligne par ligne |

Masquage systematique : `redactSecrets` puis licences `NT-*` -> `[licence masquee]`,
jetons Discord et `sk-*` -> `[masque]`, affectations `cle=valeur` -> `cle=[masque]`,
identifiants Discord -> `…1234` (les mentions de salon gardent leur identifiant,
necessaire a l'ouverture du ticket).

## Branchements cibles

- `commands.ts` : commande `ticket` (spec + `v2Text`, envoi du panneau du salon
  via `sendTicketOpenedPanelWithV2Fallback`).
- `packs3.ts` : `tickets-ouverts` (spread du spec existant + `v2Text`),
  `aide-tickets`, `aide-modmail`.
- `extensions.ts` : reponses des commandes d'extension (succes et erreur
  interne) portent un `v2Text` ; la commande reste identique, l'embed
  historique sert de repli dans la branche generique de `bots.ts`.
- `bots.ts`, `http.ts`, `packs.ts` : aucun changement (le panneau extensions
  etait deja en V2 depuis V2-108).

## Garde-fous

- Aucun marqueur `V2-*` dans le texte rendu.
- Payload strict : uniquement `components` et `flags`, jamais `content` ni `embeds`.
- Boutons conserves (`v2Rows`) et modales inchangees.
- Invariants : 25 migrations, slash 435 / 223 / 23, version 0.4.0, 12 emojis.
- Test `v2112-tickets-components-v2.test.ts` : Container 17 + TextDisplay 10,
  12 emojis, masquage, troncature 4000, repli 50035, ancres de branchement,
  invariants de compteurs.

Cette livraison clot la vague Components V2 des vues de commandes.
