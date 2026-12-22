# V2-91 - Assistant IA opt-in (BYOK)

## Objectif
Ajouter un module assistant IA opt-in, desactive par defaut sans cle API, configure par serveur dans le panneau admin. Il repond de facon bornee aux mentions du bot et propose un triage de ticket au staff, sans jamais executer d action sensible automatiquement.

## Configuration et secrets
- Fournisseurs: Groq, OpenAI ou compatible HTTPS public. URL compatible validee (https, hote public, sans identifiants).
- Cle API chiffree via la cle de chiffrement serveur et stockee dans ModuleSettings (aucune migration Prisma, 25 inchangees).
- Cle toujours masquee dans les reponses admin, l audit, les erreurs, le panneau et /health. Aucun jeton Discord dans les variables Render.
- Limites bornees: tokens par requete (50-2048), requetes par jour (1-5000), debit par minute (1-120), delai fournisseur.

## Comportement
- Mentions: reponse bornee (1200 caracteres), nettoyage des mentions @everyone/@here, repli silencieux si IA inactive et repli explicite si fournisseur en erreur ou timeout.
- Triage staff: resume, categorie, priorite, reponse suggeree, proposition d action. Les propositions sont stockees en file avec expiration, recontrole des permissions et validation staff explicite obligatoire; aucune execution automatique.
- Routes admin protegees session + CSRF: /api/admin/ai, /api/admin/ai/config, /api/admin/ai/tickets/triage, /api/admin/ai/proposals, /api/admin/ai/proposals/approve, /api/admin/ai/proposals/reject.
- Panneau embarque: vue Assistant IA (#ia) avec configuration, triage et file de propositions.

## Compatibilite
- Sans nouvelle commande slash: 435 / 223 / 23 inchangees.
- Sans nouvelle migration Prisma: 25 inchangees.
- Version 0.3.27.
