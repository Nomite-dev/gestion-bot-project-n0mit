# V2-46 — Registre d’extensions, panneau manager et isolation

## Registre typé
- Statuts explicites : `installed_default`, `available`, `coming_soon`, `invalid`.
- **Partenariats** est `installed_default`, gratuite, avec handler réel et `quotaExempt: true` : elle ne consomme pas le quota Free.
- Les extensions futures sans handler réel restent `coming_soon` : `canInstallExtension` refuse leur installation (`coming_soon` ou `no_handler`).
- Un manifeste invalide est isolé en `invalid`, sans commande chargée et avec erreur assainie.
- Quota : `extensionQuota(plan, entries)` compte les extensions installées non exemptées (limite 1 en gratuit, illimitée en Premium).

## Aide et panneau manager
- `?aide` ne montre que les commandes des extensions installées et actives ; désactiver une extension masque ses commandes.
- Un onglet discret **Extensions** affiche les badges `Bientôt disponible` et `Invalide`, sans exposer de secret.
- Le panneau manager `?extensions` / `/extensions` est réservé au propriétaire du bot, au propriétaire du serveur ou à un manager (`Gérer le serveur`).
- Il affiche la santé, active/désactive ou isole une extension sans interrompre le bot ; une extension en erreur est isolée par disjoncteur après échecs répétés et les autres continuent de répondre.

## Contrat d’isolation Phase 2/3 (SDK)
`ExtensionProviderGuard` expose `timeoutMs`, `failureThreshold`, `cooldownMs`, `maxConcurrent`, un disjoncteur avec statut `circuit_open`, le statut `provider_error`, et `maskProviderSecrets` pour assainir toute erreur fournisseur (clés `vhp_`, licences, Bearer, secrets génériques).
