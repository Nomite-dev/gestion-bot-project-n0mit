# V2-12 — Handlers d'actions d'automatisations

## Objectif
Passer au-delà du handler `log` avec des effets Discord utiles, protégés par la hiérarchie et
idempotents, ainsi qu'une journalisation d'audit persistante.

## Action types disponibles
| Type | Config | Effet |
| --- | --- | --- |
| `log` | libre | Conserve le détail dans le journal des automatisations. |
| `alert_channel` | `channelId` (ou `targetChannelId`), `message`/`content`/`template` optionnel | Envoie une alerte texte dans un salon textuel. |
| `alert_dm` | `userId`/`targetUserId`/`recipientId` optionnel (sinon acteur, `payload.userId` ou `payload.memberId`), message optionnel | Envoie une alerte en message privé. |
| `assign_role` | `roleId` (ou `targetRoleId`), `userId` optionnel (mêmes replis) | Ajoute un rôle après contrôle de hiérarchie. |
| `audit_log` | `action` (défaut `automation.audit`), `target` (défaut guilde), `note`/`message` optionnel | Écrit une ligne dans `audit_logs` via Prisma. |

Les gabarits acceptent `{{automation.id}}`, `{{automation.name}}`, `{{event.id}}`,
`{{event.type}}`, `{{guild.id}}`, `{{channel.id}}`, `{{actor.id}}` et `{{payload.*}}`.
Les messages sont limités à 1900 caractères ; les mentions sont désactivées par défaut
(`allowedMentions.parse = []`). Sans message, l'alerte reprend le nom de l'automatisation et le type d'événement.

## Garde-fous de hiérarchie (`assign_role`)
`evaluateAutomationRoleHierarchy` refuse avant tout appel Discord :
- `role_managed` : rôle géré par une intégration ;
- `role_everyone` : rôle @everyone (identifiant égal à la guilde) ;
- `role_not_below_bot` : rôle au niveau ou au-dessus du rôle le plus haut du bot ;
- `target_not_below_bot` : membre cible au niveau ou au-dessus du rôle le plus haut du bot.

L'adaptateur `createDiscordAutomationGateway` vérifie aussi `guild_not_found`, `bot_member_not_found`,
`role_not_found` et `member_not_found`. Si le membre possède déjà le rôle, il répond
`alreadyAssigned: true` sans second appel d'écriture (`role_already_assigned`).

## Idempotence et audit
- L'exécuteur réserve `automationId:eventId:actionId` avant chaque handler ; un rejeu (même avec une
  nouvelle instance d'exécuteur partageant le store) produit `skipped / already_executed` sans
  nouvel envoi DM, attribution ou audit.
- En production, `apps/bot/src/index.ts` injecte `createPrismaAutomationIdempotencyStore()` :
  les reçus sont persistés dans `automation_action_receipts` et survivent à un redémarrage.
- `audit_log` inclut `idempotencyKey`, l'automatisation, l'événement, l'action et l'acteur déclencheur ;
  les notes et métadonnées sont assainies (jetons, secrets, mots de passe masqués).

## Branchements
- `packages/automations/src/handlers.ts` : handlers purs, garde de hiérarchie, écrivain d'audit Prisma.
- `apps/bot/src/automation-discord.ts` : passerelle Discord (salon, DM, rôle) sur le client existant.
- `apps/bot/src/automation-center.ts` : accepte `gateway`, `auditWriter` et `idempotency` ; enregistre
  les handlers par défaut et l'écrivain d'audit Prisma.
- `apps/bot/src/index.ts` : micro-branchement de la passerelle Discord et du store d'idempotence Prisma.
- Aucune migration nouvelle (les tables `audit_logs` et `automation_action_receipts` existent déjà).
- `bots.ts`, `http.ts`, `packs.ts` et `packs3.ts` ne sont pas modifiés.

## Écarts connus
- Aucun test live contre l'API Discord : passerelle et handlers testés avec des doubles en mémoire.
- Les définitions d'automatisations ne sont toujours pas créées depuis le panel (table vide par défaut).
- Les alertes sont du texte simple (pas d'embeds ni de composants) et les DM fermés échouent sans retry.
- L'idempotence est au plus une fois : un handler en échec après réservation n'est pas rejoué automatiquement.
