# V2-100 - Hygiene des cles API et migration ephemeral

## Hygiene du coffre
- Indicateur borne d anciennete calcule depuis la derniere rotation : OK sous 90 jours, alerte a partir de 90 jours, expiree a 180 jours (bornes 3650 jours).
- Champs exposes dans GET /api/admin/api-keys : updatedAt, ageDays, expiresAt, expiresInDays, status (missing|ok|warn|expired|unknown), message, formatValid, formatMessage.
- Pre-validation POST /api/admin/api-keys/validate (session + CSRF) pour les cles IA BYOK et Blacklist avant rotation, sans ecriture, sans audit et sans renvoi de secret.
- verification du format des cles stockees chiffrees sans jamais exposer leur contenu.
- onglet Cles API : badges d anciennete/expiration et de format, appel de la pre-validation avant confirmation.

## Reponses ephemeral
- bots.ts migre de l option depreciee ephemeral vers flags: MessageFlags.Ephemeral (MessageFlags importe de discord.js).
- Les options non ephemeres utilisent flags: 0.

## Garde-fous
- Aucune migration Prisma (25 inchangees), aucune commande slash ajoutee (435 / 223 / 23).
- Aucune nouvelle dependance.
