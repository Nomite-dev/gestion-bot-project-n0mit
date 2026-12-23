# V2-118 : cadrage des commandes slash au-dela de la limite Discord

Ce document diagnostique l'avertissement de demarrage « Commandes slash au-dela
de la limite Discord » et fixe un plan de resorption **sans** modifier les
compteurs actuels. Aucune commande n'est supprimee, renommee ni deplacee par ce
lot : c'est un cadrage, pas une migration.

## 1. Constat mesure

Valeurs relevees sur le service en ligne (`/health` -> `slash.counts`) et dans
le journal de demarrage Render :

| Mesure | Valeur |
| --- | --- |
| Commandes disponibles (plan runtime) | **435** |
| Commandes uniques | **223** |
| Enregistrees au global | **100** |
| Enregistrees par serveur | **100** |
| Ignorees (au-dela de la limite) | **23** |
| Doublons | **0** |
| Sous-commandes regroupees | **228** |

Limites Discord appliquees : `SLASH_LIMITS` = 100 commandes globales,
100 commandes par serveur, 25 sous-commandes par parent. Invariant de release :
**435 / 223 / 23**.

L'avertissement `Commandes slash au-dela de la limite Discord` est donc
**attendu** : il signale 23 commandes qui ne peuvent pas etre enregistrees en
slash, et qui restent accessibles en prefixe et dans l'aide.

## Liste des 23 commandes concernees (ordre du plan de demarrage)

```
annonce-idee
evenement
uuid
outils-nombres
procedure-ban
procedure-unban
procedure-signalement
qui-contacter
ou-est-le-panneau
aide-vocal
aide-giveaway
aide-sondages
aide-annonces
aide-modmail
aide-formulaires
outils-finance
tirage-au-sort
melanger
fibonacci
nombre-premier
ppcm
hexadecimal
romain
```

Cette liste est identique a `SLASH_PREFIX_ONLY_DOCUMENTED` (`apps/bot/src/slash-report.ts`)
et le diagnostic de `/health` la compare au plan runtime (`documented:true`).

## Repartition par famille

Format : `famille|noms separes par des virgules`.

```
aides|aide-vocal,aide-giveaway,aide-sondages,aide-annonces,aide-modmail,aide-formulaires
procedures|procedure-ban,procedure-unban,procedure-signalement
numerique|outils-nombres,fibonacci,nombre-premier,ppcm,hexadecimal,romain,melanger,uuid
divers|annonce-idee,evenement,qui-contacter,ou-est-le-panneau,outils-finance,tirage-au-sort
```

Soit **6 aides + 3 procedures + 8 utilitaires numeriques + 6 divers = 23**.
Aucune commande n'apparait dans deux familles.

## Lecture par famille

- **Aides dediees (6)** : chaque `aide-*` double une rubrique deja atteignable
  depuis le centre d'aide (`/aide`). Leur valeur en slash est faible.
- **Procedures (3)** : `procedure-ban`, `procedure-unban`,
  `procedure-signalement` sont des pages de procedure, lues rarement et deja
  citees dans l'aide.
- **Utilitaires numeriques (8)** : conversions et calculs, utilises au coup par
  coup ; le prefixe est le mode naturel.
- **Divers (6)** : `annonce-idee`, `evenement`, `qui-contacter`,
  `ou-est-le-panneau`, `outils-finance`, `tirage-au-sort`.

## Options de resorption (non appliquees ici)

| Option | Effet | Compteurs | Risque |
| --- | --- | --- | --- |
| A. Regroupement sous parents (`/outils nombre`, `/procedure ban`, `/aide vocal`) | Ramene des commandes de premier niveau sous des parents existants (25 sous-commandes max par parent) | **Modifie** disponibles et uniques | Moyen : reecriture de definitions, alias et aide a realigner |
| B. Retrait du plan global des seules aides dediees | Libere jusqu'a 6 places | **Modifie** disponibles et uniques | Faible sur le comportement, mais casse l'invariant de release |
| C. Statu quo documente (recommandé a court terme) | Rien ne change ; l'avertissement reste attendu | **Inchanges : 435 / 223 / 23** | Nul |

**Decision de ce lot : option C.** L'avertissement est un signal de saturation,
pas une anomalie : 0 doublon, 0 alias perdu, 100 % des commandes accessibles en
prefixe. Une resorption (option A ou B) n'a de valeur que si elle apporte un
usage reel ; elle exigerait sa propre PR, avec mise a jour explicite de
l'invariant 435 / 223 / 23, des tests de comptage et de la documentation
d'aide.

## Seuils de reexamen

Reprendre ce cadrage si l'un de ces points survient :

1. une demande staff ou utilisateur explicite d'acces slash a une des 23 commandes ;
2. plus de **23** commandes ignorees (nouvelle derive, a traiter comme une regression) ;
3. un doublon ou une collision d'alias detecte dans le plan runtime ;
4. un changement de limite cote Discord (global, par serveur ou sous-commandes).

## Ce que ce lot ne fait pas

- aucune commande ajoutee, retiree ou renommee ; **aucun alias** modifie ;
- compteurs **435 / 223 / 23** inchanges, 25 migrations inchangees, 12 emojis inchanges ;
- aucune migration ajoutee ni modifiee ;
- aucun changement dans `bots.ts`, `http.ts`, `packs.ts` ni `packs3.ts` ;
- aucune modification du plan de synchronisation ni du comportement de demarrage.

## Garde non regressive

`apps/bot/test/v2118-slash-overflow-plan.test.ts` verifie que ce document reste
aligne sur le code : liste des 23 commandes identique a
`SLASH_PREFIX_ONLY_DOCUMENTED`, familles disjointes couvrant exactement ces 23
noms, invariants et limites rappeles, absence de secret. Toute derive de la
documentation fait echouer la CI.
