# V2-96 - persistance des quotas IA et seuils 80 / 100

## Objet
Les compteurs journaliers du budget IA (requetes et tokens estimes) survivaient mal a un redemarrage Render : ils vivaient uniquement en memoire. V2-96 les persiste dans la table `module_settings` deja presente, sous la cle de module `<botId>:ai-usage`, sans nouvelle migration Prisma.

## Regles
- Persistance bornee : 500 entrees maximum, uniquement le jour UTC courant, ecriture differee de 1,5 s.
- Repli memoire silencieux : si la base refuse la lecture ou l'ecriture, le bot continue sans erreur visible.
- Aucune cle API, aucun secret et aucun contenu de ticket dans le stockage ni dans les reponses.
- Seuils : 80 % = alerte, 100 % = coupure. Exposes dans `/api/admin/ai` (`usageThresholds`, `usageAlerts`, `usagePersistence`) et dans la vue `#ia` (pourcentages, badge ALERTE 80 %, badge COUPE 100 %, mode persistant ou memoire).

## Garde-fous
- Commandes slash inchangees : **435 / 223 / 23**.
- Migrations Prisma inchangees : **25**.
- Aucune reecriture globale de `bots.ts`, `http.ts`, `packs.ts`, `packs3.ts`.

## Tests
`apps/bot/src/v296-ai-quota-persistence.test.ts` couvre la restauration apres redemarrage, le repli memoire, les seuils 80 / 100, l'absence de secret dans les routes, et les gardes slash / migrations.
