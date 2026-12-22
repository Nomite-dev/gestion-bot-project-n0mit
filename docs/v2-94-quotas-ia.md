# V2-94 - Quotas journaliers IA par serveur

## Objectif

Eviter toute facture IA imprevue en BYOK en plafonnant, pour chaque serveur, les requetes et les tokens estimes sur une journee. Le bot, les tickets et les autres modules continuent de fonctionner sans dependance a l IA.

## Regles

- Plafond de requetes par serveur : champ `maxRequestsPerDay` (1 a 5000).
- Plafond de tokens estimes par serveur : champ `maxTokensPerDay` (1000 a 5 000 000), valeur par defaut 50 000.
- Compteur en memoire, cle bot + serveur + jour UTC, sans nouvelle table ni migration Prisma.
- Reinitialisation propre au changement de jour UTC ; le etat expose `resetAt`.
- Coupure automatique des qu un plafond est atteint : `cutoff`, `cutoffReason` = `requests` ou `tokens`.
- Mentions : repli silencieux si quota epuise, sans reponse repetitive.
- Triage automatique a l ouverture : repli silencieux, le ticket reste ouvert.
- Triage manuel : repli explicite avec code `quota_exceeded`, sans bloquer le staff.
- Aucune cle API, aucun prompt et aucun contenu de ticket dans l etat d usage.

## Exposition

- `GET /api/admin/ai` : ajoute `usage` (liste bornee des compteurs).
- `GET /api/admin/ai/config?botId=...&guildId=...` : ajoute `usage` pour le serveur selectionne, avec plafonds, compteurs, coupure et date de reinitialisation.
- Vue `#ia` : champ `Max tokens / jour (budget serveur)`, compteur requetes/tokens, badge `OK` ou `COUPE`, date de reinitialisation.
- `/health` : ajoute seulement `usageTracked`, sans secret.

## Compatibilite

- `bots.ts`, `http.ts`, `packs.ts` et `packs3.ts` ne sont pas reecrits globalement ; seules des insertions ciblees sont faites dans les appels IA et la sante.
- Aucune nouvelle commande slash : **435 / 223 / 23** inchangees.
- Aucune nouvelle migration Prisma : **25 inchangees**.

## Preuve

| Point | Statut | Verification |
|---|---|---|
| Plafond requetes, coupure au seuil | Verifie | Test Vitest dedie |
| Plafond tokens estimes, coupure au seuil | Verifie | Test Vitest dedie |
| Reinitialisation journaliere UTC | Verifie | Test Vitest dedie |
| Repli sans cle et quota epuise | Verifie | Test Vitest dedie |
| Routes `/api/admin/ai`, config et vue `#ia` | Verifie | Test Vitest + marqueurs panneau |
| Slash et migrations inchanges | Verifie | Test Vitest |
| Facturation fournisseur reelle | Non teste | Aucun appel payant en CI |
| Recette Discord live du repli | Partiel | Logique couverte, pas de serveur Discord de test |
