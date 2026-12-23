# Release 0.5.0 — vague Components V2 (V2-105 à V2-114)

Date : 2026-12-23

Clôture de la vague de migration Discord vers Components V2. Dix PR livrées,
une par sujet, sans réécriture globale des fichiers cœurs et avec repli embed
garanti sur chaque vue.

## Lots livrés

| Lot | PR | Contenu |
| --- | --- | --- |
| V2-105 | #168 | Socle V2 : discord.js >= 14.19.0 dans les 21 manifests, sonde version/flag/builders, conteneur type 17 + texte type 10 borné à 4000 caractères. |
| V2-106 | #169 | Vue `?version` / `/version` en V2 avec repli embed. |
| V2-107 | #170 | Statut API en V2. |
| V2-108 | #171 | Panneau extensions en V2, boutons et sélecteurs conservés. |
| V2-109 | #172 | Centre d'aide en V2, pagination et recherche conservées. |
| V2-110 | #173 | Diagnostics et statistiques en V2. |
| V2-111 | #174 | Vues de modération en V2. |
| V2-112 | #175 | Tickets, tickets ouverts, aide tickets et retours d'extension en V2. |
| V2-113 | #176 | Accueil/bienvenue, rôles/salons et journal en V2. |
| V2-114 | #177 | Partenariats, automatisations, économie/boutique, tirages-sondages, niveaux et assistant IA en V2. |

## Garanties tenues

- Payload strict : `Container` type 17 + `TextDisplay` type 10, `flags: IsComponentsV2`,
  aucun `content` ni `embeds` ; le flag reste confiné dans `components-v2-compat.ts`.
- Repli automatique : tout refus du payload V2 (code 50035) ou client incompatible
  réexpédie l'embed historique via `sendSpecWithV2Fallback`.
- Douze émojis Lucide de la charte en pied de conteneur, synchronisation idempotente.
- Masquage strict des jetons, clés et licences ; aucun marqueur de lot dans le texte rendu.
- Boutons, sélecteurs et modaux existants conservés dans les conteneurs V2.

## Invariants

25 migrations Prisma, slash 435 / 223 / 23, 12 émojis d'application, aucun secret
dans le dépôt. Version applicative portée à **0.5.0**.

## Points non couverts

- Rendu visuel réel des conteneurs dans le client Discord non inspecté.
- Repli V2 non provoqué volontairement en production.
- Conversion des `ephemeral:` dépréciés laissée à une PR d'hygiène dédiée.
