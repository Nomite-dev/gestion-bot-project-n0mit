# Recette live et surveillance longue duree (0.5.0)

Protocole court pour valider le service en conditions reelles et le garder sain
dans la duree. A executer apres chaque deploiement, puis une fois par mois.

## 1. Prealables

- acces au panneau (`/app.js`) et a un serveur de recette avec le bot installe ;
- acces Render au service `nomite-bot-aeus` et a ses journaux ;
- `/health` joignable ; rappel : un scrape HTML de cette route peut renvoyer
  `503` alors que l'API repond — utiliser un appel HTTP direct.

## 2. Recette Components V2 (environ 10 minutes)

Pour chaque vue, verifier quatre points : conteneur unique, pied avec les douze
emojis de la charte, aucun marqueur interne `V2-*` dans le texte affiche, et
boutons / selecteurs / modaux d'origine toujours presents.

| Vue | Commande | Attendu |
| --- | --- | --- |
| Version | `/version` et `?version` | Conteneur V2, version 0.5.0, pied 12 emojis, meme contenu que l'embed historique |
| Aide | `/aide` puis une categorie | Pagination et recherche conserves, boutons cliquables |
| Extensions | panneau extensions | Selecteur d'extension et boutons d'action conserves |
| Diagnostics | `/diagnostic` | Statistiques bornees, aucun jeton ni cle affiche |
| Moderation | une sanction recente | Identifiants reduits a `...1234`, mentions `<#...>` / `<@...>` preservees |
| Tickets | panneau ticket puis un ticket ouvert | Boutons de prise en charge et de fermeture conserves |
| Accueil / journal | vues d'accueil et test du journal | Meme rendu, aucun contenu en double |

Critere d'echec : un message sans conteneur, un pied incomplet, un marqueur
`V2-*` visible, ou un bouton absent = regression a traiter avant de considerer
le deploiement conforme.

## 3. Recette du repli 50035

Le repli ne peut pas etre force proprement en production : il est **verifie par
test** (`sendSpecWithV2Fallback` avec refus 50035 simule). En live, on controle
seulement son absence de nuisance :

1. envoyer la meme commande deux fois de suite : aucune erreur visible, aucune
   reponse en double ;
2. verifier dans les journaux qu'aucun `level:error` n'apparait apres ces envois ;
3. si un repli se declenche reellement, l'utilisateur doit recevoir l'embed
   historique complet, et le journal doit le signaler en avertissement — jamais
   un echec silencieux ni un message vide.

Critere d'echec : reponse vide, erreur d'interaction, ou message sans pied.

## 4. Mesure du cold start (plan gratuit)

Render endort le service ; la premiere requete le reveille. Protocole :

1. relever `uptimeSec` et `startedAt` sur `/health` ;
2. mesurer le temps jusqu'a la premiere reponse 200 avec un appel direct
   (`curl -s -o /dev/null -w '%{time_total}' https://nomite-bot-aeus.onrender.com/health`) ;
3. renouveler trois fois, noter la mediane.

Reference observee : reveil typique de 20 a 60 s apres une longue veille. Seuils :

- **> 90 s** sur deux mesures consecutives : verifier le deploiement et les logs ;
- **deux pings consecutifs en 502 ou 503** : alerter (c'est la regle de
  surveillance du ping automatique) ;
- uptime qui repart de zero sans deploiement : redemarrage inattendu, verifier
  les journaux Render a l'heure exacte.

## 5. Seuils de surveillance

| Indicateur | Seuil d'alerte | Source |
| --- | --- | --- |
| Disponibilite `/health` | 2 echecs consecutifs (502/503) | ping automatique |
| Latence `pingMs` | > 500 ms de facon repetee | `/health` |
| Fautes de module | `moduleHealth.faultsRecent > 0` | `/health` |
| Erreurs applicatives | toute ligne `level:error` | journaux Render |
| Secrets dans les journaux | toute occurrence de jeton, cle ou licence | journaux Render |
| Deploiement | statut different de `live` apres 10 min | Render |
| Migrations | plus ou moins de 25, ou migration non appliquee | demarrage + CI |
| Slash | compteurs differents de 435 / 223 / 23 | `/health` -> `slash.counts` |
| Emojis | total different de 12 apres synchronisation | journaux de demarrage |
| Avertissements attendus | 2 seulement (mode manager, 23 slash hors limite) | journaux Render |

Tout avertissement supplementaire, ou plus de deux avertissements, est un signal
a qualifier avant de clore la journee.

## 6. Rotation des secrets et des cles

| Secret | Frequence | Procedure |
| --- | --- | --- |
| Secret HMAC du pont SchoolBot | 90 jours, ou immediatement si doute | nouvelle valeur de 32 caracteres minimum, poser la variable Render, redeployer, mettre a jour l'emetteur (un seul secret accepte a la fois) |
| Cles API du panneau | 90 jours | revoquer puis recreer dans le panneau, verifier `/api/admin/api-keys/validate` |
| Jeton Discord par serveur | a la demande | chiffre en base (AES-256-GCM), jamais reaffiche ; remplacement via le panneau |
| `adminToken` et `encryptionKey` | annuelle ou en cas d'incident | rotation planifiee, redeploiement, verification `/health` |

Regles constantes : aucun secret en depot, aucune valeur en clair dans les
journaux ou les reponses, jamais de jeton de bot dans les variables Render
(le service tourne en mode manager).

## 7. Checklist apres chaque deploiement

1. statut Render `live` et revision egale au commit de `main` ;
2. `/health` `ok:true`, version 0.5.0, compteurs slash 435 / 223 / 23 ;
3. journaux : 0 erreur, 0 secret, exactement 2 avertissements connus ;
4. synchronisation des emojis : 12 au total, aucun doublon ;
5. une commande V2 representative envoyee (section 2), pied complet ;
6. migrations : 25, toutes appliquees ;
7. journal interne de livraison mis a jour.

## 8. Non couvert par ce protocole

- validation visuelle sur tous les clients Discord (mobile, bureau, navigateur) ;
- charge reelle au-dela de deux serveurs ;
- restauration complete de base (voir `docs/rollback-restauration-postgresql.md`) ;
- rotation automatisee des secrets (les rotations restent manuelles).
