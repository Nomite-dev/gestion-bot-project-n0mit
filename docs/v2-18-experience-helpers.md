# V2-18 — Helpers et presets d’expérience Discord

## Ajouts purs (package @nomite/experience)
- **Digest serveur** : buildServerDigest transforme les métriques de serveur et le résumé /health V2-17 en synthèse lisible (statut, modules, automatisations, points clés, vigilance), sans Discord ni base.
- **Gabarits tickets/réponses** : TICKET_TEMPLATES (4 gabarits), RESPONSE_TEMPLATES (6 réponses), TICKET_EXPERIENCE_PRESETS (support, communauté, RP scolaire), rendu par renderTicketTemplate / renderResponseTemplate avec valeurs échappées et mentions de masse neutralisées.
- **Garde-fous d’embeds** : guardEmbed borne titre, description, champs, total 6000 caractères, coupe les champs vides, valide couleur et date, neutralise @everyone/@here ; EMBED_PRESETS et applyEmbedPreset fournissent 4 presets cohérents.

## Intégration
- Le résumé santé /health V2-17 expose désormais un champ digest (et le panel/commande existants peuvent l’afficher), sans nouvelle route ni nouvelle commande.
- Aucune migration Prisma, aucun changement du catalogue à 437 commandes, aucun secret ni fichier .env modifié.
- Les nouveaux modules sont autonomes et n’importent jamais @nomite/core, afin de rester compatibles avec un bundle client Next.
