# V2-30 — Vague D : Modération et Owner sur panel-kit

## Objectif
Migrer les retours clés de modération et de pilotage propriétaire sur le socle commun `panel-kit`, avec des libellés courts, un garde-fou marque blanche et un masquage strict des licences.

## Commandes migrées
- `sanctions-recentes` : total et dernières sanctions réelles en champs structurés, bouton `Actualiser`.
- `avertissements` (alias `casier`, `warns`, `dossier`) : total et sanctions du membre en champs structurés ; pas d’actualisation cassée sans membre ciblé, accès vers `sanctions-recentes`.
- `licence-info` : clé de licence toujours masquée, plan réel, accès vers `licence-verifier`.
- `licence-verifier` : contrôle en lecture seule, clé masquée, plan et bot concernés.
- `sauvegarde` : carte de confirmation avec état de configuration et nombre de réglages sauvegardés ; aucun bouton d’actualisation à effet de bord.

## Garanties
- Nouveau module `apps/bot/src/moderation-owner-panels.ts` branché sur `STRUCTURED_PANEL_COMMANDS` / `buildStructuredPanel`, sans modifier `bots.ts`, `http.ts`, `packs.ts` ni `packs3.ts` globalement.
- Masquage strict de toute clé `NT-…` reconnaissable dans le titre, la description, les champs et le pied des cinq cartes.
- Libellés de boutons ≤ 22 caractères, sans ellipse ni troncature.
- Registre inchangé : 437 commandes, aucun doublon, aucun conflit d’alias.
- Aucun `.env`, aucun secret, aucune migration.

## Tests
- Nouveau fichier `apps/bot/src/v230-vague-d.test.ts` : déclaration des commandes, cartes sanctions/avertissements/licence/sauvegarde, libellés courts, marque blanche, masquage strict, non-régression school-rp, licences et partenariats.
- Mise à jour des attentes `STRUCTURED_PANEL_COMMANDS` dans les tests existants.
