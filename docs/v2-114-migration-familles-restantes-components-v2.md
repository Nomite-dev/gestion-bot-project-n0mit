# V2-114 — Migration des six familles restantes en Components V2

## Objet

Dernier lot de migration Discord : les six familles qui n'avaient pas encore de
rendu Components V2 passent au socle V2-105/106, avec conservation systématique
de l'embed historique comme repli.

| Famille | Domaine de charte | Commandes couvertes |
| --- | --- | --- |
| Partenariats | `general` | `partenariat` (panneau interactif) |
| Automatisations | `administration` | aucune commande à vue : centre admin web et notices runtime |
| Économie et boutique | `jeux` | `solde`, `daily`, `payer`, `riche`, `boutique`, `boutique-ajouter`, `boutique-acheter`, `aide-economie` |
| Tirages, sondages et suggestions | `jeux` | `giveaway` (`tirage`), `sondage` (`poll`) |
| Niveaux et progression | `activite` | `niveau`, `topniveau` (`classement`, `level`, `rank`), `stats-messages`, `ma-fiche` |
| Assistant IA | `outils` | aucune commande à vue : réponse en contenu simple sur mention |

Les familles « automatisations », « suggestions » et « assistant IA » n'émettent
aucune vue embed côté Discord : leur rendu est un panneau web ou une réponse en
contenu simple. Elles n'ont donc pas de vue à convertir ; le module fournit tout
de même leurs domaines de charte et leurs libellés pour rester homogène.

## Principe

Un seul module, `apps/bot/src/families-v2.ts`, porte le rendu texte des six
familles. Les specs existantes (`EmbedSpec`) ne sont pas réécrites : elles
reçoivent un `v2Text` calculé à partir de leur titre, description, champs et
pied, via `withFamilyV2Text(name, spec)`.

Deux points d'accroche seulement dans `bots.ts` :

- chemin préfixe : `const spec = withFamilyV2Text(cmd.name, await cmd.run(ctx, t));`
- chemin slash : `const spec = withFamilyV2Text(cmd.name, await cmd.run(ctx, target));`

Les vues déjà migrées (tickets, aide, structure, diagnostics, modération,
extensions, statut API, version) ne sont jamais écrasées : un `spec.v2Text`
existant est conservé tel quel. Les commandes hors familles traversent la
fonction sans modification (même référence d'objet).

Le panneau `partenariat` ne passe pas par le chemin des specs : il est construit
comme `PanelPayload`. Ses deux branches d'envoi (préfixe et slash) passent
désormais par `sendSpecWithV2Fallback` avec `buildPartnersPanelV2Text(payload)`,
les rangées de boutons étant conservées via `v2Rows`.

## Garanties

- Payload strict : conteneur type 17 + texte type 10, `flags: IsComponentsV2`,
  aucun `content` ni `embeds` ; le flag reste confiné dans `components-v2-compat.ts`.
- Repli garanti : tout refus du payload V2 (code 50035, client incompatible,
  vue absente) réexpédie l'embed historique via `sendSpecWithV2Fallback`.
- Douze emojis Lucide de la charte en pied de conteneur, via `appEmoji` (signature
  à deux arguments : domaine + repli Unicode).
- Troncature à 4000 caractères, champs bornés (10 champs, description 1200,
  valeur 400, pied 200).
- Masquage systématique : `redactSecrets`, licences `NT-*`, jetons Discord,
  clés `sk-*`, affectations `clé=valeur`, identifiants Discord hors mentions.
- Aucun marqueur `V2-*` dans le texte rendu.
- Aucun bouton ni modal existant n'est modifié.

## Tests

`apps/bot/src/v2114-families-components-v2.test.ts` vérifie le rendu des six
familles, le masquage, la troncature, la conservation des vues déjà migrées,
le payload V2 strict, le repli 50035, l'absence de `IsComponentsV2` et de
`ContainerBuilder` dans le module, et les invariants du dépôt (25 migrations,
version 0.4.0, 12 emojis, plan slash 435/223/23, registre complet).

## Invariants conservés

25 migrations, compteurs slash 435 / 223 / 23, version 0.4.0, 12 emojis
d'application synchronisés de façon idempotente, aucun secret dans le dépôt.
