# V2-99 - Coffre de cles API : rotation, revocation et tracabilite des tests

## Objectif

Encadrer le pilotage des cles API du bot depuis le panneau admin (session + CSRF) sans jamais reafficher un secret, et conserver la trace des derniers tests declines depuis Discord.

## Portee

- Cles IA BYOK : stockees dans module_settings `<botId>:ai-assistant` (chiffrees AES-256-GCM via BOT_ENCRYPTION_KEY), par serveur.
- Cle Blacklist : surcharge stockee dans module_settings `__blacklist__ / api-credentials` (chiffree), prioritaire sur BLACKLIST_API_KEY au demarrage et appliquee a chaud au garde-fou BlacklistApiGuard. Une revocation retire la surcharge : la variable d environnement reprend la main.
- Derniers tests : module_settings `<botId>:api-tests`, un enregistrement horodate par cible (ai, blacklist), resume borne a 240 caracteres et passe par redactSecrets.

## Routes admin (prefixe /api/admin/api-keys)

- `GET /api/admin/api-keys?botId=&guildId=` : etat du coffre (configure, cle masquee sur 4 caracteres, fournisseur, actif) et derniers tests.
- `POST /api/admin/api-keys/rotate` : body { botId, guildId, target: "ai" | "blacklist", apiKey, confirm: true }.
- `POST /api/admin/api-keys/revoke` : body { botId, guildId, target, confirm: true }.

Toutes exigent une session administrateur valide ; les POST exigent aussi le double-submit CSRF. Sans session : 403 session_required. Sans CSRF : 403 csrf_required. Sans confirm : 400 confirmation_required.

## Validation et masquage

- IA : longueur 16 a 256, caracteres [A-Za-z0-9._-], prefixe gsk_ pour Groq, sk- pour OpenAI, jeton libre pour compatible. Cle etrangere au fournisseur refusee avant tout chiffrement.
- Blacklist : longueur 24 a 128, caracteres [A-Za-z0-9._-].
- Masque strict : **** + 4 derniers caracteres uniquement. La cle en clair n apparait ni dans la reponse, ni dans l audit, ni dans /health, ni dans les journaux.

## Audit dedie

- admin.api_key.rotate (target <botId>:<guildId>:ai ou blacklist:api)
- admin.api_key.revoke
- admin.api_key.test (pose par l enregistrement du dernier test)

Details bornes : cible, fournisseur, cle masquee, dates, indicateur hadKey. Jamais la valeur en clair.

## Cote bot

- Les boutons Tester IA et Tester Blacklist enregistrent la date, le resultat (ok/echec) et le resume borne via recordApiTest, puis repondent comme avant en ephemere.
- La commande prefixe api affiche l etat des API, la cle Blacklist du coffre masquee si elle existe, et les deux derniers tests. Sans secret.

## Limites connues

- Le statut /health de la Blacklist continue de refleter la configuration d environnement ; l etat du coffre est expose dans /api/admin/api-keys et dans le panneau (onglet Cles API).
- La rotation de la cle Blacklist ne change pas BLACKLIST_API_HMAC_SECRET (variable d environnement inchangee).
- Aucune migration Prisma ajoutee (25 inchangees), aucune commande slash ajoutee (435 / 223 / 23).
