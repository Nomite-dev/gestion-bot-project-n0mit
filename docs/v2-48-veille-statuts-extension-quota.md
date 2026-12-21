# V2-48 — Veille des statuts, extension interne soumise au quota

## Extension branchée
- **Veille des statuts** (`veille-statuts`) est une extension interne réelle déclarée `available` : elle possède un vrai handler (`answerVeilleStatuts`), la commande `veille-statuts etat:<contrôles>` et reste installable.
- Le handler est local et déterministe : il lit des contrôles `service=statut` (virgules, points-virgules ou espaces), ignore casse et accents, reconnaît les synonymes usuels (`ok`, `en ligne`, `dégradé`, `down`, etc.) et produit une synthèse `Opérationnel`, `Dégradé`, `Hors ligne` ou `Inconnu` avec les points d’attention.

## Quota Free vs Premium
- `veille-statuts` n’est pas exemptée de quota (`quotaExempt: false`) : son installation compte dans la limite gratuite de 1 extension.
- `ExtensionRuntime.install(plan, id)` vérifie d’abord `canInstallExtension` : en plan gratuit, un emplacement déjà occupé renvoie `quota` et un message d’upgrade Premium ; en Premium, la limite est illimitée.
- La commande tente l’installation au premier usage avec le plan courant. Un refus de quota affiche « Quota d’extensions atteint » sans crash. Le retrait est possible via `uninstall` pour les extensions disponibles installées à la demande.

## Isolation d’erreur
- Même contrat que V2-47 : l’exécution passe par `runExtension` et le garde-fou SDK (timeout, disjoncteur, concurrence, masquage des secrets).
- Une panne fournisseur renvoie `provider_error` assaini (`vhp_••••••••`), puis l’extension est isolée en `circuit_open` après le seuil d’échecs. Les autres extensions continuent de répondre et la réactivation remet le disjoncteur à zéro.
- Côté commande, une panne devient un message générique « Extension momentanément indisponible ».

## Tests
- Vitest V2-48 couvre la synthèse des états (casse/accents, statuts dégradé/hors ligne, entrée vide ou inconnue), la déclaration disponible/installable, le quota Free consommé et le blocage d’une seconde extension face à Premium, l’exécution réelle et la commande, `provider_error` masqué, `circuit_open` et reprise, le message générique et le masquage de l’aide quand l’extension est désactivée.
