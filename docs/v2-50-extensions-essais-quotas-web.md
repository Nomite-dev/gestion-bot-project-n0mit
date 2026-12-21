# V2-50 — Essais d’extensions, quotas fins et panneau web

## Essais temporaires
- Un essai dure 7 jours (`EXTENSION_TRIAL_DAYS`), une seule fois par extension et par serveur.
- Champs Prisma ajoutés à `guild_extension_states` : `trialUsed`, `trialStartedAt`, `trialExpiresAt` (migration `20261221170000_v2_50_extension_trials`).
- À l’expiration, l’extension redevient disponible sans consommer le quota ; un nouvel essai est refusé (`already_tried`) mais une installation normale reste possible si le quota le permet.

## Quotas stricts
- Le quota Free (1 extension comptabilisée par serveur) et Premium (illimité) est calculé sur l’état effectif chargé depuis Prisma, par serveur.
- `partenariats` et `faq-auto` restent gratuites et hors quota ; `veille-statuts` et les extensions disponibles sont comptabilisées.
- L’essai respecte le quota avant démarrage.

## Panneau web
- Route Next `/api/manager/extensions` : lecture de l’état et actions `enable`, `disable`, `isolate`, `trial`, avec contrôle du scope `extensions.manage` (clés owner/manager) et audit via `performManagerAdminAction`.
- Relais serveur vers `GET/POST /api/bots/:botId/guilds/:guildId/extensions` du bot (jeton manager jamais exposé au navigateur, sorties masquées par `maskSecrets`).
- Section « Extensions par serveur » ajoutée dans `apps/web/src/app/page.tsx`.

## Nettoyage ping
- Le doublon module `ping` déjà fourni par le bot n’émet plus d’avertissement au démarrage ; l’alias intégré `latence` reste intact.

## Tests
`apps/bot/src/v250-extensions-trial-quota.test.ts` et `apps/web/src/app/api/manager/extensions/route.test.ts`.
