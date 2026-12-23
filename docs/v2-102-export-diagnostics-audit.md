# V2-102 - export borne des diagnostics et filtre d audit

## Objectif
- Exporter la passation et les diagnostics en JSON ou Markdown borne, via POST `/api/admin/handover/export` avec `format: 'json' | 'markdown'` (defaut texte conserve).
- Protections : session + CSRF obligatoires, aucune cle ni jeton dans la sortie.
- Sources : slash-report, sante des modules, statuts masques des cles API, etat des extensions. Une source indisponible est signalee `partial: true` avec repli documentaire pour les commandes slash.
- Vue Audit admin : filtre serveur par action, statut et recherche, limite bornee a 50 entrees via `/api/pilotage/audit`.

## Bornes
- JSON : 16000 caracteres, listes limitees a 50 elements puis allegees si besoin.
- Markdown : 12000 caracteres.
- Audit : action 40 caracteres, recherche 80, limite 50.
