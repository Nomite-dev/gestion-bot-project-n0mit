# V2-101 - Documentation stricte des 23 commandes slash ignorees

## Perimetre

Le plan de synchronisation Discord reste inchange : **435 commandes disponibles**, **223 commandes uniques** et **23 commandes ignorees** au-dela de la limite de 100 commandes globales + 100 commandes par serveur. Aucune commande slash n'est ajoutee, retiree ou renommee ; les alias et l'acces prefixe sont conserves.

## Liste exacte des 23 commandes ignorees

1. `annonce-idee`
2. `evenement`
3. `uuid`
4. `outils-nombres`
5. `procedure-ban`
6. `procedure-unban`
7. `procedure-signalement`
8. `qui-contacter`
9. `ou-est-le-panneau`
10. `aide-vocal`
11. `aide-giveaway`
12. `aide-sondages`
13. `aide-annonces`
14. `aide-modmail`
15. `aide-formulaires`
16. `outils-finance`
17. `tirage-au-sort`
18. `melanger`
19. `fibonacci`
20. `nombre-premier`
21. `ppcm`
22. `hexadecimal`
23. `romain`

## Motif et repli

Ces commandes depassent le quota Discord apres dedoublonnage et regroupement sous parents a sous-commandes. Elles restent accessibles en **prefixe** et dans **l'aide**. Le diagnostic est expose sans secret dans :

- `GET /health` : champ `slash` (limites, compteurs, liste des noms, repli `prefixe+aide`, aliases conserves) ;
- `GET /api/diagnostics` : meme objet `slash` au niveau de la reponse.

## Garde-fous

- Aucune migration Prisma : 25 migrations inchangees.
- Version inchangee : 0.3.30 ; `CHANGELOG[0]` inchange.
- Tests Vitest dedies `v2101-slash-ignored.test.ts` : liste documentee, compteurs 435/223/23, bornage de liste, cablage `/health` et `/api/diagnostics`, absence de secret.
