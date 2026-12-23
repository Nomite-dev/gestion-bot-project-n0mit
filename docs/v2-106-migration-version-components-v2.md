# V2-106 — première vue Components V2 : ?version

## Périmètre

La commande isolée `?version` / `/version` (alias `nouveautes`) affiche désormais son contenu avec un **Container type 17** et un **TextDisplay type 10** lorsque le client et l'API Discord acceptent Components V2. Le reste du bot demeure sur les embeds existants.

## Construction

- Texte généré par `buildVersionV2Text` dans `version-info.ts`, avec les pictogrammes de la charte résolus via `appEmoji` (repli Unicode exact si l'émoji d'application n'est pas actif).
- Troncature systématique à **4000 caractères** avant construction du TextDisplay.
- Payload limité à `flags: MessageFlags.IsComponentsV2` et `components`, sans `content`, `embeds`, sticker ni poll.
- L'embed historique reste construit dans `buildVersionEmbed` et sert de repli.

## Repli automatique

`sendSpecWithV2Fallback` tente le payload V2 uniquement si la vue fournit `v2Text` et si le socle V2-105 est disponible. Si le payload est refusé par Discord (par exemple 50035) ou si le client ne supporte pas le flag, l'embed historique est envoyé à la place. Les autres commandes suivent leur chemin embed existant sans tentative V2.

## Invariants

- Version applicative inchangée : **0.4.0**.
- Migrations : **25**, aucune nouvelle.
- Slash : **435 / 223 / 23**.
- Synchronisation idempotente des **12 émojis Lucide** inchangée.
- Aucune réécriture globale de `bots.ts`, `http.ts`, `packs.ts` ou `packs3.ts` : seuls les deux points d'envoi des commandes non structurées dans `bots.ts` délèguent au helper de repli.

## Limites

Le rendu visuel final dans le client Discord reste à contrôler après déploiement. Les 25 occurrences `ephemeral:` et les autres vues ne sont pas migrées dans cette PR.
