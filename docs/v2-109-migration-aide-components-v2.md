# V2-109 - Centre d'aide en Components V2 avec repli garanti

## Objectif
Migrer `?aide` / `/aide` vers Components V2 (Container type 17 + TextDisplay type 10),
en conservant le panneau embed historique comme repli automatique.

## Perimetre livre
- `apps/bot/src/help-v2.ts` (nouveau) : `buildHelpV2Text`, `buildHelpV2Payload`,
  `sendHelpWithV2Fallback`, `helpV2Summary`. Reutilise le socle V2-105/106 sans le
  modifier : conteneur type 17, texte type 10 borne a 4000 caracteres, 12 emojis de la
  charte via `appEmoji`, masquage inchange.
- `apps/bot/src/bots.ts` : extraction de `helpContext` (contexte partage), branchement
  des deux points d envoi (prefixe et slash) sur `sendHelpWithV2Fallback`, et routeur
  d interactions alimente par `buildHelpV2Payload` avec `fallbackFor` sur l embed.
- `apps/bot/src/help-router.ts` : dependance optionnelle `fallbackFor` ; si un panneau
  V2 est refuse par Discord (`update` puis `editReply`), le routeur rejoue la vue en
  embed avant de signaler l erreur. Sans `fallbackFor`, comportement inchange.

## Contrat du payload
- `flags: MessageFlags.IsComponentsV2` uniquement dans `components-v2-compat`.
- Un seul conteneur : texte puis menus et boutons existants (`aide:cat`, `aide:sub`,
  `aide:nav:*`, `aide:home`, `aide:search`, `aide:close`).
- Aucun `content`, `embeds`, sticker ou poll.
- Troncature systematique a 4000 caracteres, marqueur de version absent du rendu.

## Invariants
- 25 migrations Prisma, aucune nouvelle.
- Compteurs slash 435 / 223 / 23 inchanges.
- Version applicative 0.4.0.
- 12 emojis applicatifs, synchronisation idempotente inchangee.

## Repli
`sendSpecWithV2Fallback` renvoie `{ mode: 'legacy', reason: 'absent' | 'incompatible' | 'refuse' }`
et l embed historique est envoye a la place ; le message `Repli Components V2 vers embed`
est journalise en avertissement.

## Verification
Tests dedies `v2109-help-components-v2.test.ts` : structure V2, 12 emojis, menus conserves,
troncature, repli sur refus 50035, invariants et branchements. CI verte, Render live et
`/health` sans erreur.
