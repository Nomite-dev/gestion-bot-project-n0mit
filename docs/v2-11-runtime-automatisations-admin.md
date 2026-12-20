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
  d'actions (handlers `log`, `alert_channel`, `alert_dm`, `assign_role` et `audit_log` depuis V2-12), le moteur (profondeur 3) et le runtime. Sans provider
  explicite, il charge les définitions actives depuis PostgreSQL via
  `loadActiveAutomationDefinitions({ botId })`.
- `snapshot(limit)` retourne le titre « Centre admin — Automatisations », `botId`, `enabled`,
  le nombre d'automatisations chargées, les statistiques et les dernières entrées du journal.
- `bindAutomationEvents(client, runtime)` écoute `messageCreate`, `guildMemberAdd` et
  `guildMemberUpdate` (ajout de rôles) sans modifier les fichiers historiques `bots.ts`.

## Définitions persistées (`packages/automations/src/definitions.ts`)
- Modèle Prisma `AutomationDefinitionRecord` (`automation_definitions`), migration
  `20261220190000_v2_11_automation_definitions` : `botId`, `guildId`, `name`, `enabled`,
  `trigger`, `conditions`, `actions`, cooldowns et quotas.
- `loadActiveAutomationDefinitions` filtre `botId`, `enabled: true` et le serveur (`guildId`
  ou `*`), valide les lignes JSON (trigger/conditions/actions) et ignore les lignes invalides
  sans faire échouer le runtime. Le quota est borné entre 1 et 500.

## Branchement minimal (micro-branchements documentés)
- `apps/bot/src/index.ts` : instancie le centre, appelle `bindAutomationEvents` après le
  branchement existant, ajoute `automations` au health et au serveur HTTP.
- `apps/bot/src/http.ts` : `HealthPayload.automations?`, `ServerOptions.automations?` et route
  lecture seule `GET /api/automations` (répond `{ enabled: false, journal: [] }` si absente).
- `apps/bot/package.json` : dépendance `@nomite/automations`.

## Écarts connus
- Aucun test live contre l'API Discord (adaptateurs et branchement testés en mémoire).
- Les définitions d'automatisations sont chargées depuis PostgreSQL ; la table `automation_definitions`
  reste vide par défaut tant qu'aucune définition n'y est créée.
- V2-12 ajoute les handlers `alert_channel`, `alert_dm`, `assign_role` et `audit_log` (voir
  `docs/v2-12-handlers-actions-automatisations.md`).
- Le panneau Next expose désormais `/api/automations` (proxy serveur avec clé admin) et affiche
  le snapshot du centre admin dans une section dédiée ; le health l'expose aussi.
