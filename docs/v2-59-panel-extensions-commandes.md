# V2-59 — Panel UTF-8, extensions manager complètes et commandes triées

- Encodage : `<meta charSet="utf-8" />` dans le layout Next, `application/json; charset=utf-8` par défaut côté bot, test Vitest scannant sources et assets base64 (zéro mojibake).
- Extensions : déclarer, valider/autoriser, ajouter, activer/désactiver, essayer, isoler, retirer/supprimer. Le registre refuse le retrait d’une extension `installed_default` et une extension déclarée n’est ni active ni exécutable avant autorisation.
- Audit : chaque action d’extension est journalisée côté manager avec scope `extensions.manage`, secret jamais inclus.
- Commandes : guides, procédures et commandes purement informatives restent accessibles mais sont repliées en secondaire ; référentiel web aligné à 415 commandes (12 catégories, 415 implémentées).
- Migrations : aucune nouvelle migration (22 existantes).
