# V2-45 — Partenariats : code serveur visible et invitation Discord automatique

## Panneau ?partenariat
- Le code serveur (VH-XXXXXX) reste en tête du panneau et apparaît désormais dans un bloc de code dédié « Code serveur à partager ».
- Un champ « Code serveur (à copier) » et le bouton court **Rappeler le code** (16 caractères) permettent au staff de réafficher le code en message éphémère copiable.

## Invitation automatique
- Quand l'invitation est vide lors de l'activation, de l'auto-init 404, de « Modifier ma fiche » ou d'une resynchronisation avec PUT, le bot tente de créer une invitation Discord permanente.
- Garde-fou permission **CreateInstantInvite** vérifié au niveau du serveur et du salon ; le bot choisit en priorité les salons d'annonces/staff configurés, puis le salon système et les autres salons texte accessibles.
- En cas de refus Discord ou de permission absente, le PUT continue sans invitation et un message de repli clair invite à ajouter « Créer une invitation » ou à renseigner une invitation manuelle.
- Les erreurs Discord sont assainies (aucun jeton ni clé VH_PARTNER_KEY exposé) et les tests utilisent des salons simulés.

## Tests
- `apps/bot/src/v245-partners-code-invite.test.ts` : 13 tests.
- Garde `panel-labels.test.ts` étendue au bouton « Rappeler le code ».
