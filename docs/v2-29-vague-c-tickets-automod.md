# V2-29 — Vague C : Tickets et Automod sur panel-kit

## Périmètre livré

Les retours des commandes ciblées passent désormais par le routeur de panneaux structurés et le socle `panel-kit` :

- **Tickets** : `ticket`, `tickets-ouverts`, `aide-tickets`.
- **Automod** : `automod`, `automod-etat`, `antiraid-etat`.

Aucune commande, aucun alias et aucune description de catalogue ne sont ajoutés ou retirés : le registre reste à 437 commandes.

## Comportement

- `ticket` envoie dans le salon privé une carte `Ticket ouvert` avec le sujet réel, le demandeur, le bouton court `Fermer` et le rappel `/close`. La confirmation de création et le cas « ticket déjà ouvert » sont structurés en champs `Salon` / `Sujet`.
- `tickets-ouverts` expose le total et un champ par ticket (salon, auteur, sujet), plafonné aux 20 derniers comme auparavant.
- `aide-tickets` détaille Ouvrir / Lister / Fermer / Réglages sans modifier le comportement de `guide-tickets`.
- `automod` renvoie une carte avec l’état réel activé ou désactivé et un bouton `Voir l’état` sans action destructive.
- `automod-etat` lit le statut global `guildConfig.automod` et les règles du module (invitations, liens, mentions, mots, rôles exemptés).
- `antiraid-etat` lit la protection et le seuil réels.
- Les panneaux informatifs ont un bouton `Actualiser` routé par le mécanisme existant `admin:refresh:<commande>`; les commandes à effet de bord (`ticket`, `automod`) n’ont pas de bouton d’actualisation.

## Garanties

- `createPanelCard` applique le garde-fou marque blanche à tous les titres, descriptions, champs et pieds de carte ; les données saisies (sujet de ticket, réglages) sont filtrées avant affichage.
- Libellés de composants limités à 22 caractères au plus, sans ellipse : `Fermer`, `Actualiser`, `Voir l’état`, `Panneau complet`.
- Aucun changement dans `bots.ts`, `http.ts`, `packs.ts`, ni de réécriture globale de `packs3.ts`.
- Aucun secret, aucun `.env`, aucune migration.

## Tests

`apps/bot/src/v229-vague-c.test.ts` couvre les six panneaux, les libellés courts, le filtrage marque blanche et les non-régressions `school-rp`, licences et partenariats. `admin-panels.test.ts` vérifie la liste étendue des commandes structurées.
