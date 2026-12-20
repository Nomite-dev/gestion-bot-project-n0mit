# V2-11 — Runtime automatisations et centre admin

## Objectif
Brancher les événements Discord clés sur le moteur d'automatisations, exposer un état
observable (compteurs + journal) et rendre cet état consultable depuis le panel admin.

## Runtime Discord (`packages/automations/src/discord-runtime.ts`)
- Adaptateurs purs et testables sans Discord :
  - `messageToAutomationEvent` : ignore messages vides, sans guilde, auteurs bots et webhooks ;
  - `memberJoinToAutomationEvent`, `roleAddToAutomationEvent`, `ticketOpenToAutomationEvent`.
- `AutomationRuntime` : filtre bots, déduplication par identifiant d'événement (fenêtre glissante
  1000 par défaut), statistiques (`eventsReceived`, `dispatched`, `executed`, `skipped`,
  `failed`, `blockedLoops`, `ignoredBotMessages`, `ignoredDuplicates`,
  `ignoredWhileDisabled`), `setEnabled`, `status` et `panelSnapshot(limit)`.
- Toute exception du moteur est absorbée dans `lastError` : le client ne reçoit jamais d'erreur.

## Centre admin (`apps/bot/src/automation-center.ts`)
- `createAutomationCenter({ botId, definitions, journal })` compose le journal, l'exécuteur
  d'actions (handler `log` par défaut), le moteur (profondeur 3) et le runtime.
- `snapshot(limit)` retourne le titre « Centre admin — Automatisations », `botId`, `enabled`,
  le nombre d'automatisations chargées, les statistiques et les dernières entrées du journal.
- `bindAutomationEvents(client, runtime)` écoute `messageCreate`, `guildMemberAdd` et
  `guildMemberUpdate` (ajout de rôles) sans modifier les fichiers historiques `bots.ts`.

## Branchement minimal (micro-branchements documentés)
- `apps/bot/src/index.ts` : instancie le centre, appelle `bindAutomationEvents` après le
  branchement existant, ajoute `automations` au health et au serveur HTTP.
- `apps/bot/src/http.ts` : `HealthPayload.automations?`, `ServerOptions.automations?` et route
  lecture seule `GET /api/automations` (répond `{ enabled: false, journal: [] }` si absente).
- `apps/bot/package.json` : dépendance `@nomite/automations`.

## Écarts connus
- Aucun test live contre l'API Discord (adaptateurs et branchement testés en mémoire).
- Les définitions d'automatisations ne sont pas encore chargées depuis PostgreSQL : le centre
  utilise `definitions: () => []` tant qu'un registre persistant n'est pas branché.
- Le handler d'action disponible est `log` uniquement.
- Le panneau Next n'affiche pas encore `/api/automations` ; la route et le health l'exposent.
