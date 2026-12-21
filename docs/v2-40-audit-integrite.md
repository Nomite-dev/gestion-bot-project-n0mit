# V2-40 — Audit intégral et fiabilité des interactions

## Portée
- Inventaire central des `custom_id` boutons, sélecteurs (String, Channel, Role, User) et modales dans `interaction-coherence.ts`.
- Filet central dans `panel-kit.ts` : détection et suppression des collisions de `custom_id` avant envoi (Discord 50035).
- Suppression des routes orphelines `partenariat:action` et `cfg:refresh`.
- Acquittement immédiat (< 3 s) avant les opérations réseau/DB longues : configuration, rôles à réaction, modération, tickets, actualisation admin, aperçu Partenariats.

## Démarrage Render
- `boot-errors.ts` distingue un jeton Discord invalide d'une panne réelle. Le bot concerné est marqué `invalid_token` avec un avertissement unique, sans bloquer la reprise des autres bots.

## API Partenariats
- Enveloppe `{ ok, data }` normalisée sans casser le format plat documenté.
- `/health` expose une télémétrie sûre : clé toujours masquée (`vhp_••••••••`), forme des clés de réponse réelle (`lastResponseShape`) et horodatage, jamais les valeurs ni le jeton.
