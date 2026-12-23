# V2-107 — statut API / extensions en Components V2

## Périmètre

La vue « état des API » (commande préfixe `?api` et bouton « État des API » du panneau extensions) affiche désormais son contenu avec un **Container type 17** et un **TextDisplay type 10** lorsque le client et l'API Discord acceptent Components V2. L'embed et le message texte historiques restent les replis automatiques.

## Construction

- Texte généré par `buildBotApiStatusV2Text` dans `bot-api-status.ts`, avec les pictogrammes résolus via `appEmoji` (repli Unicode exact si l'émoji d'application n'est pas actif) et la bande des 12 domaines de la charte.
- Aucune nouvelle source de données : `collectBotApiStatus` reste l'unique collecte, déjà bornée et sans appel externe.
- Masquage strict : chaque valeur dynamique passe par `maskApiValue`, qui cumule la rédaction existante (`redactSecrets`) et la neutralisation des jetons longs alphanumériques (`••••`).
- Troncature systématique à **4000 caractères** avant construction du TextDisplay.
- Payload limité à `flags: MessageFlags.IsComponentsV2` et `components`, sans `content`, `embeds`, sticker ni poll.

## Repli automatique

`sendSpecWithV2Fallback` tente le payload V2 uniquement si la vue fournit `v2Text` et si le socle V2-105 est disponible. Si Discord refuse le payload (par exemple 50035) ou si le client ne supporte pas le flag, l'embed historique (préfixe) ou le message éphémère historique (bouton) est envoyé à la place.

Chemin interaction : l'éphémère est conservé en fusionnant `MessageFlags.Ephemeral` avec le flag V2 uniquement sur le payload V2 ; le repli garde son `content` éphémère d'origine.

## Invariants

- Version applicative inchangée : **0.4.0**.
- Migrations : **25**, aucune nouvelle.
- Slash : **435 / 223 / 23**.
- Synchronisation idempotente des **12 émojis Lucide** inchangée.
- Aucune réécriture globale : seuls les deux points d'envoi de la vue API dans `bots.ts` changent (`http.ts`, `packs.ts`, `packs3.ts` intacts).

## Limites

Le rendu visuel final dans le client Discord reste à contrôler après déploiement. Le repli n'est pas provoqué volontairement en production, il est couvert par un refus simulé en test. Les autres vues et les 25 occurrences `ephemeral:` ne sont pas migrées dans cette PR.
