# V2-31 — Partenariats : salons persistés, mention et anti-doublon 429

## Livré
- **Sélecteurs de salons persistés par serveur** dans le panneau Partenariats :
  - `salon_annonces` : publication automatique sur `accepted`, retrait du message sur `ended`.
  - `salon_staff` : notifications sur `request`, `refused` et `cancelled`.
- **Choix de mention** : `Aucune mention` par défaut, puis `@here` ou `@everyone` uniquement sur choix explicite du staff. Les textes partenaires passent toujours par `neutralizeMassMentions`.
- **Persistance** dans `ModuleSettings` (clé `__partenariats__` par serveur), sans migration Prisma ni secret.
- **Dispatch `onEvent`** branché dans le runtime Partenariats et le `BotRunner`, via un transport Discord dédié.
- **Anti-doublon éphémère 429** : `PartnerNoticeGuard` + `replyPartnerNoticeOnce` dédupliquent les messages identiques par membre et fenêtre de 5 s, avec acquittement silencieux du doublon.
- **Bouton clair `Modifier la fiche`** dans le panneau, ouvrant le modal existant et conservant `PUT /v1/partners/servers/{guild_id}`.
- **Tests Vitest** : `v231-partners-channels.test.ts` (normalisation, persistance par serveur, adaptateur Prisma, panneau, publication/retrait, mention, staff, erreurs, anti-doublon 429).

## Fichiers
- `apps/bot/src/partners-channels.ts` (nouveau)
- `apps/bot/src/partners-notices.ts` (nouveau)
- `apps/bot/src/partners-command.ts`
- `apps/bot/src/panel-kit.ts`
- `apps/bot/src/bots.ts`
- `apps/bot/src/index.ts`
- `apps/bot/src/v231-partners-channels.test.ts` (nouveau)

## Contraintes respectées
- Aucun `.env` ni secret dans le code ou les réglages.
- Pas de réécriture globale de `bots.ts`, `http.ts`, `packs.ts`, `packs3.ts` : ajouts ciblés uniquement.
- Aucun `@everyone` forcé : mention par défaut `none`, `allowedMentions.parse = []`.
