# Isolation d'exécution et quarantaine (V2-09)

`ExtensionSandbox` (dans `@nomite/sdk`) confine chaque exécution d'extension :

- **Timeout** : `timeoutMs` (5 s par défaut) annule la tâche via `AbortSignal` et renvoie `code: 'timeout'`.
- **Absorption des erreurs** : toute exception est retournée dans un résultat typé, jamais propagée au processus hôte ; les extensions sont isolées les unes des autres.
- **Quarantaine automatique** : après `maxFailures` échecs consécutifs (3 par défaut), l'extension passe en `quarantined` et toute exécution ultérieure est refusée sans lancer le code. Un succès remet le compteur à zéro.
- **Désactivation d'urgence** : `disable(extensionId, raison)` coupe immédiatement l'extension sans affecter les autres ni le bot ; `reset()` réactive de façon contrôlée.
- **Confinement de concurrence** : un plafond d'exécutions simultanées par extension (`maxConcurrentPerExtension`, 4 par défaut) renvoie `code: 'concurrency'`.
- `status()` et `snapshot()` exposent l'état pour le panneau et les diagnostics.
