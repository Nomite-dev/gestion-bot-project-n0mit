# V2-119 — Centre de santé et d'incidents (0.6.0-A)

## Constat

La supervision existante est éclatée : `/health` du bot renvoie l'état brut, le panneau
affiche des modules, mais rien ne rassemble en une vue unique la latence, le cold start,
les invariants de la 0.5.0 et les incidents déduits. Les seuils de surveillance du
`docs/runbook-recette-live-0.5.0.md` sont écrits pour un humain, pas pour le panneau.

## Livré

| Élément | Rôle |
|---|---|
| `apps/web/src/lib/health-center.ts` | Modèle d'affichage en lecture seule : normalisation, seuils, invariants, incidents, masquage |
| `apps/web/src/lib/health-center.test.ts` | 10 tests Vitest sur les seuils, les dérives et le masquage |
| `apps/web/src/app/api/manager/health-center/route.ts` | GET JSON lecture seule, limitation de débit réutilisée |
| `apps/web/src/app/sante/page.tsx` | Page `/sante`, rendu serveur, aucun bouton d'action |

## Règles appliquées

- **Aucun effet de bord** : la bibliothèque ne lit ni n'écrit en base, ne fait aucun appel
  réseau ; elle reçoit `/health` et un historique déjà chargé.
- **Aucune valeur inventée** : un champ absent reste `null` et s'affiche « inconnu ».
- **Masquage strict** : la vue complète passe par `maskSecrets` avant de sortir, donc un
  jeton présent dans un message d'erreur est remplacé par des puces.
- **Seuils explicites** : latence bonne jusqu'à 250 ms, élevée jusqu'à 800 ms, critique
  au-delà ; cold start si le service tourne depuis 120 s ou moins avec une latence élevée.
- **Invariants vérifiés** : 435 / 223 / 23, 228 sous-commandes groupées, zéro doublon,
  12 émojis Lucide. Toute dérive produit un incident, sans jamais corriger automatiquement.

## Incidents couverts

`health_indisponible`, `service_degrade`, `reconnexion_requise`, `latence_critique`,
`latence_elevee`, `cold_start`, `modules_coupes`, `erreurs_modules`,
`invariants_slash`, `emojis_desynchronises`, `deploiement_non_live`.

## Périmètre non modifié

- Aucune commande slash : compteurs toujours **435 / 223 / 23**, zéro nouvelle commande.
- Aucune migration : **25** inchangées.
- Les quatre fichiers cœurs (`bots.ts`, `http.ts`, `packs.ts`, `packs3.ts`) sont intacts.
- Aucune écriture, aucun secret, aucun jeton dans le dépôt.

## Non couvert

- L'historique des déploiements n'est pas encore branché sur une source (Prisma ou API
  Render) : la vue accepte un tableau et l'annonce comme « absent » sinon.
- Le rendu visuel de `/sante` n'est pas vérifié dans un navigateur réel.
