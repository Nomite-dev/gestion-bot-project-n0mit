# V2-61 — Journaux multi-salons, simulation et vérification à l’arrivée

## §7 Journaux
- Routage par catégorie : modération, messages, membres, vocal. Un salon dédié est prioritaire ; sinon le salon général historique (`logChannelId`) reste utilisé.
- Commande : `/logs configurer categorie:<moderation|messages|members|vocal> salon:#...` ou `desactiver:true`.
- Anti-boucle : les messages du bot, systèmes, embeds seuls, messages postés dans un salon de journal ou déjà journalisés sont ignorés ; le module mémorise les identifiants de ses propres messages.
- Rétention : `/logs retention jours:7..365` (défaut 90) et `/logs purger` (au plus 100 suppressions par salon), plus balayage périodique toutes les 6 h.

## §6 / §8 Garde-fous
- Automod : `/filtre simulation actif:true` journalise `[SIMULATION] ...` sans supprimer le message ni expulser/exclure. Le mode dry-run est aussi respecté par l’automod intégré.
- AntiRaid : `/antiraid simulation actif:true` journalise les raids et saccages simulés sans rôle de quarantaine, timeout, kick ni incident persistant.
- Vérification à l’arrivée : table `arrival_verifications` (migration 24), `/verification-arrivee configurer mode:button|temp_role salon:#...`. Le bouton utilise un customId persistant `verify:arrival:<id>` ; le rôle temporaire est retiré à la validation ou à l’expiration, avec expulsion optionnelle.

## Exploitation
- La migration `20261221190000_v2_61_arrival_verifications` doit être appliquée avant le redémarrage.
- Les vérifications terminales sont purgées après 90 jours et incluses dans l’export/suppression RGPD.
- Tests dédiés : `packages/core/src/log-routing.test.ts`, `modules/logs/src/v261-logs-multi-channels.test.ts`, `modules/automod/src/v261-dry-run.test.ts`, `modules/antiraid/src/v261-dry-run.test.ts`, `modules/verification/src/v261-arrival-verification.test.ts`.