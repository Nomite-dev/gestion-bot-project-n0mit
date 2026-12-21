# V2-43 — Assistant de configuration, journal unifié et diagnostic serveur

- `?setup` et `/setup` ouvrent un assistant guidé en 5 étapes (aperçu, accueil, journal, modération, tickets) avec progression réelle et boutons vers chaque rubrique.
- Le panneau Journal reste piloté par un ChannelSelectMenu et quatre toggles par catégorie, avec un bouton de test réel du salon.
- `?diagnostic-serveur` vérifie 7 permissions, la hiérarchie des rôles, les références supprimées (salon d’accueil, journal, autorole) et affiche le statut masqué de l’API Partenariats sans jamais exposer la clé.
