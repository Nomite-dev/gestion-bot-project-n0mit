# Audit des commandes (historique)

> Mise à jour : le référentiel de référence est désormais `docs/referentiel-commandes.md` et le module `packages/core/src/command-catalog.ts` — 415 commandes natives au 22/12/2026. Les tableaux ci-dessous conservent l’audit d’exécution historique de 436 entrées.

Chaque commande a été exécutée avec un faux contexte, avec et sans arguments (outil : `tools/audit-commandes.cjs`).

**Résultat : 436 commandes, aucune ne plante, aucun doublon.**

| Type | Nombre |
|---|---|
| ok | 304 |
| page d'information | 55 |
| générateur sans dépendance | 40 |
| action à vérifier | 37 |

- *page d'information* : lit la configuration du serveur et explique (guides, procédures, aides), n'agit pas.
- *générateur sans dépendance* : dés, blagues, heure, uuid... fonctionne sans serveur.
- *action à vérifier* : le banc d'essai n'a détecté aucun effet. Souvent un faux négatif (l'effet passe par un salon ou un helper simulé), à confirmer en vrai sur un serveur de test.

## Anomalies

- `clean` : annonçait « demande de suppression enregistrée » sans rien supprimer. **Corrigé** : délègue à `purge`.
- `utilisateur`, `roleinfo` : signalées par le banc d'essai à cause de la simulation (faux contexte incomplet), pas de défaut réel constaté.

## Outils (196)

| Commande | Description | Type |
|---|---|---|
| `acres-hectares` | Convertit des acres en hectares. | ok |
| `acronyme` | Fabrique un acronyme à partir d une expression. | ok |
| `addition` | Additionne des nombres. | ok |
| `age` | Calcule un age a partir d une date. | ok |
| `aide` | Liste les commandes disponibles, par catégorie. | ok |
| `aleatoire` | Nombre aléatoire entre deux bornes. | ok |
| `anagramme` | Dit si deux mots sont des anagrammes. | ok |
| `ans-jours` | Convertit des années en jours. | ok |
| `arrondi` | Arrondit a l entier le plus proche. | ok |
| `ascii` | Donne le code ASCII de chaque lettre. | ok |
| `barre` | Barre le texte. | ok |
| `bars-psi` | Convertisseur : bars en psi. | ok |
| `base64` | Encode un texte en base64. | ok |
| `base64-decode` | Decode un texte base64. | ok |
| `base64-encode` | Encode un texte en base64. | ok |
| `bases` | Convertit un nombre dans plusieurs bases. | ok |
| `binaire` | Traduit un texte en binaire. | ok |
| `bits-octets` | Convertisseur : bits en octets. | ok |
| `boosters` | Liste des boosters du serveur. | ok |
| `botinfo` | Résumé du bot et de son hébergement. | ok |
| `calc` | Calcule une expression simple. | ok |
| `calcul` | Calcule une operation simple, par exemple 12*3+4. | ok |
| `calories-joules` | Convertisseur : calories en joules. | ok |
| `camel` | Transforme en camelCase. | ok |
| `camel-case` | Transforme un texte en camelCase. | ok |
| `celsius-fahrenheit` | Convertit des degrés Celsius en Fahrenheit. | ok |
| `cesar` | Chiffre un texte avec le décalage de César. | ok |
| `changelog` | Dernieres evolutions du bot. | page d'information |
| `chevaux-kw` | Convertisseur : chevaux en kW. | ok |
| `cite` | Met le texte entre guillemets. | ok |
| `cl-ml` | Convertisseur : centilitres en ml. | ok |
| `cm-pouces` | Convertit des centimetres en pouces. | ok |
| `codes-ascii` | Donne le code de chaque caractère. | ok |
| `commandes-utiles` | Rappelle les commandes de base. | page d'information |
| `compte-a-rebours` | Compte les jours avant une date. | ok |
| `compte-lettre` | Compte une lettre dans un texte. | ok |
| `compte-mots` | Compte les mots et caractères. | ok |
| `compte-voyelles` | Compte les voyelles. | ok |
| `cuilleres-ml` | Convertisseur : cuilleres a soupe en ml. | ok |
| `date` | Date du jour. | générateur sans dépendance |
| `degres-radians` | Convertisseur : degrés en radians. | ok |
| `division` | Divise les nombres donnes. | ok |
| `dl-ml` | Convertisseur : decilitres en ml. | ok |
| `doublons` | Repère les doublons d une liste. | ok |
| `echeance` | Ajoute des jours à une date. | ok |
| `emojicount` | Nombre d emojis du serveur. | ok |
| `en-binaire` | Convertit un texte en binaire. | ok |
| `en-hexa` | Convertit un texte en hexadecimal. | ok |
| `espaces-simples` | Remplace les espaces multiples. | ok |
| `factorielle` | Factorielle d un entier de 0 a 12. | ok |
| `fahrenheit-celsius` | Convertit des degrés Fahrenheit en Celsius. | ok |
| `fibonacci` | Donne les premiers nombres de Fibonacci. | ok |
| `gallons-litres` | Convertit des gallons US en litres. | ok |
| `go-to` | Convertisseur : Go en To. | ok |
| `grammes-onces` | Convertit des grammes en onces. | ok |
| `hectares-acres` | Convertit des hectares en acres. | ok |
| `hectares-m2` | Convertisseur : hectares en m2. | ok |
| `heure` | Heure du serveur. | générateur sans dépendance |
| `heures-minutes` | Convertit des heures en minutes. | ok |
| `hexa` | Traduit un texte en hexadecimal. | ok |
| `hexadecimal` | Convertit un nombre en hexadécimal. | ok |
| `horloge` | Heure actuelle du bot. | générateur sans dépendance |
| `id-depuis-date` | Donne l identifiant Discord d une date approximative. | ok |
| `imc` | Calcule l indice de masse corporelle. | ok |
| `infos` | Informations sur le bot, sa version et sa licence. | ok |
| `initiale` | Garde la premiere lettre de chaque mot. | ok |
| `initiale-mots` | Garde l initiale de chaque mot. | ok |
| `initiales` | Donne les initiales d un nom. | ok |
| `inverse` | Retourne un texte a l envers. | ok |
| `inverse-mots` | Inverse l ordre des mots. | ok |
| `invite` | Lien pour ajouter ce bot sur un autre serveur. | ok |
| `jours-ans` | Convertisseur : jours en années. | ok |
| `jours-entre` | Nombre de jours entre deux dates. | ok |
| `jours-heures` | Convertit des jours en heures. | ok |
| `jours-mois` | Convertisseur : jours en mois. | ok |
| `jours-semaines` | Convertisseur : jours en semaines. | ok |
| `kebab` | Transforme en kebab-case. | ok |
| `kg-livres` | Convertit des kilos en livres. | ok |
| `kg-stones` | Convertisseur : kg en stones. | ok |
| `km-miles` | Convertit des kilomètrès en miles. | ok |
| `km-milles-marins` | Convertisseur : km en milles marins. | ok |
| `kmh-mph` | Convertit des km/h en miles par heure. | ok |
| `ko-mo` | Convertit des kilooctets en megaoctets. | ok |
| `ko-o` | Convertisseur : Ko en octets. | ok |
| `kw-chevaux` | Convertisseur : kW en chevaux. | ok |
| `kwh-mj` | Convertisseur : kWh en MJ. | ok |
| `lettres-triees` | Trie les lettres. | ok |
| `lieues-km` | Convertisseur : lieues en km. | ok |
| `litres-gallons` | Convertit des litres en gallons US. | ok |
| `livres-kg` | Convertit des livres en kilos. | ok |
| `lorem` | Genere du faux texte. | ok |
| `m2-pieds2` | Convertit des mètrès carres en pieds carres. | ok |
| `m3-litres` | Convertisseur : m3 en litres. | ok |
| `maj-initiale` | Met une majuscule a chaque mot. | ok |
| `majuscule` | Passe un texte en majuscules. | ok |
| `majuscules` | Met un texte en majuscules. | ok |
| `max` | Plus grande valeur d une liste. | ok |
| `maximum` | Plus grand des nombres. | ok |
| `mediane` | Donne la médiane des nombres donnés. | ok |
| `metres-pieds` | Convertit des mètrès en pieds. | ok |
| `metres-yards` | Convertisseur : mètrès en yards. | ok |
| `miles-km` | Convertit des miles en kilomètrès. | ok |
| `milles-marins-km` | Convertisseur : milles marins en km. | ok |
| `millisecondes-secondes` | Convertisseur : ms en secondes. | ok |
| `min` | Plus petite valeur d une liste. | ok |
| `min-max` | Donne le plus petit et le plus grand. | ok |
| `minimum` | Plus petit des nombres. | ok |
| `minuscule` | Passe un texte en minuscules. | ok |
| `minuscules` | Met un texte en minuscules. | ok |
| `minutes-heures` | Convertit des minutes en heures. | ok |
| `mo-go` | Convertit des megaoctets en gigaoctets. | ok |
| `modulo` | Reste de la division entiere. | ok |
| `mois-jours` | Convertit des mois moyens en jours. | ok |
| `morse` | Traduit un texte en morse. | ok |
| `mot-de-passe` | Genere un mot de passe solide. | ok |
| `mot-inverse` | Inverse l ordre des mots. | ok |
| `mots` | Compte les mots et caracteres d un texte. | ok |
| `moyenne` | Moyenne des nombres donnes. | ok |
| `mph-kmh` | Convertit des miles par heure en km/h. | ok |
| `multiplication` | Multiplie des nombres. | ok |
| `noeuds-kmh` | Convertit des noeuds en km/h. | ok |
| `noeuds-mph` | Convertisseur : noeuds en mph. | ok |
| `nombre-premier` | Dit si un nombre est premier. | ok |
| `octets-ko` | Convertit des octets en kilooctets. | ok |
| `onces-grammes` | Convertit des onces en grammes. | ok |
| `pair` | Dit si un nombre est pair. | ok |
| `palindrome` | Dit si un texte se lit dans les deux sens. | ok |
| `parite` | Dit si un nombre est pair ou impair. | ok |
| `partage` | Partage une somme entre plusieurs personnes. | ok |
| `pgcd` | Plus grand commun diviseur de deux nombres. | ok |
| `pieds-metres` | Convertit des pieds en mètrès. | ok |
| `pieds-pouces` | Convertisseur : pieds en pouces. | ok |
| `pieds2-m2` | Convertit des pieds carres en mètrès carres. | ok |
| `ping` | Vérifie que le bot répond et affiche la latence. | ok |
| `pintes-litres` | Convertisseur : pintes US en litres. | ok |
| `pouces-cm` | Convertit des pouces en centimetres. | ok |
| `pouces-pieds` | Convertisseur : pouces en pieds. | ok |
| `pourboire` | Calcule un pourboire et le total. | ok |
| `pourcentage` | Calcule un pourcentage. | ok |
| `ppcm` | Donne le plus petit commun multiple. | ok |
| `premier` | Dit si un nombre est premier. | ok |
| `proprietaire` | Propriétaire du serveur. | ok |
| `psi-bars` | Convertisseur : psi en bars. | ok |
| `puissance` | Eleve un nombre a une puissance. | ok |
| `quintaux-kg` | Convertisseur : quintaux en kg. | ok |
| `racine` | Racine carree d un nombre. | ok |
| `radians-degres` | Convertisseur : radians en degrés. | ok |
| `region` | Region vocale du serveur. | ok |
| `remise` | Calcule un prix après remise. | ok |
| `renommer` | Change le surnom d un membre. | ok |
| `repetition` | Repete un texte. | ok |
| `retourne` | Ecirt un texte a l envers. | ok |
| `rolecount` | Nombre de rôles du serveur. | ok |
| `romain` | Convertit un nombre en chiffres romains. | ok |
| `rot13` | Chiffre un texte en ROT13. | ok |
| `saloncount` | Nombre de salons du serveur. | ok |
| `sans-doublons` | Supprime les lettres repetees. | ok |
| `sans-espaces` | Supprime tous les espaces. | ok |
| `secondes-heures` | Convertisseur : secondes en heures. | ok |
| `secondes-minutes` | Convertisseur : secondes en minutes. | ok |
| `securite-compte` | Proteger son compte Discord. | page d'information |
| `semaine` | Donne le jour et le numéro de semaine d une date. | ok |
| `semaines-jours` | Convertit des semaines en jours. | ok |
| `serveurage` | Date de création du serveur. | ok |
| `sha256` | Empreinte SHA-256 d un texte. | ok |
| `signe` | Indique le signe d un nombre. | ok |
| `slug` | Transforme un texte en identifiant sans espaces. | ok |
| `snake` | Transforme en snake_case. | ok |
| `snake-case` | Transforme un texte en snake_case. | ok |
| `somme` | Somme d une liste de nombres. | ok |
| `souligne` | Souligne le texte. | ok |
| `soustraction` | Soustrait les nombres donnes. | ok |
| `statut` | Etat du service. | page d'information |
| `stickers` | Liste les stickers du serveur. | ok |
| `stones-kg` | Convertisseur : stones en kg. | ok |
| `table` | Table de multiplication d un nombre. | ok |
| `tag` | Affiche un tag, ou le crée si tu donnes un contenu. | ok |
| `tags` | Liste les tags du serveur. | ok |
| `tasses-ml` | Convertisseur : tasses US en ml. | ok |
| `timestamp` | Convertit une date ou un horodatage. | ok |
| `titre` | Met la premiere lettre de chaque mot en majuscule. | ok |
| `to-go` | Convertisseur : To en Go. | ok |
| `toises-metres` | Convertisseur : toises en mètrès. | ok |
| `tonnes-kg` | Convertisseur : tonnes en kg. | ok |
| `tri` | Trie les lettres d un texte. | ok |
| `tva` | Ajoute la TVA a un prix. | ok |
| `unbase64` | Decode un texte base64. | ok |
| `unique` | Supprime les lettres en double. | ok |
| `uptime` | Depuis combien de temps le bot tourne. | ok |
| `url-slug` | Transforme un titre en lien propre. | ok |
| `uuid` | Genere un identifiant unique. | générateur sans dépendance |
| `vanity` | Lien personnalise du serveur. | ok |
| `variation` | Calcule une hausse ou une baisse en pourcentage. | ok |
| `verification` | Niveau de vérification du serveur. | ok |
| `voyelles` | Compte les voyelles d un texte. | ok |
| `yards-metres` | Convertisseur : yards en mètrès. | ok |

## Jeux (71)

| Commande | Description | Type |
|---|---|---|
| `8ball` | Répond a une question par oui ou non. | ok |
| `aide-economie` | Aide sur l economie virtuelle. | page d'information |
| `aide-giveaway` | Aide sur les tirages. | page d'information |
| `aide-sondages` | Aide sur les sondages. | page d'information |
| `amour` | Calcule une compatibilite amoureuse imaginaire. | ok |
| `animal` | Donne un animal au hasard. | ok |
| `annonce-idee` | Idee d annonce. | générateur sans dépendance |
| `avis` | Avis aléatoire. | générateur sans dépendance |
| `blague` | Raconte une blague. | générateur sans dépendance |
| `blague2` | Deuxieme blague. | générateur sans dépendance |
| `boost-idee` | Idee de boost serveur. | générateur sans dépendance |
| `boutique` | Affiche la boutique du serveur. | ok |
| `boutique-acheter` | Achète un article de la boutique. | ok |
| `cafe` | Choisit une boisson chaude. | ok |
| `carte` | Tire une carte. | générateur sans dépendance |
| `carte-noire` | Carte de jeu noire. | générateur sans dépendance |
| `carte-rouge` | Carte de jeu rouge. | générateur sans dépendance |
| `chiffre` | Donne ta journee en un chiffre. | ok |
| `chifoumi` | Joue a pierre feuille ciseaux contre le bot. | ok |
| `choix` | Choisit une option parmi celles separees par une barre verticale. | ok |
| `citation` | Affiche une citation. | générateur sans dépendance |
| `citation2` | Autre citation. | générateur sans dépendance |
| `compliment` | Envoie un compliment. | ok |
| `conseil` | Donne un conseil du jour. | ok |
| `couleur` | Donne une couleur au hasard. | ok |
| `daily` | Récupère ta récompense quotidienne. | ok |
| `de` | Lance un de a six faces. | générateur sans dépendance |
| `de-alias` | Alias de de. | générateur sans dépendance |
| `de100` | Lance un de a 100 faces. | ok |
| `de20` | Lance un de a 20 faces. | ok |
| `defi` | Un défi pour le serveur. | générateur sans dépendance |
| `des` | Lance deux des. | générateur sans dépendance |
| `devine` | Le bot devine un nombre entre 1 et 10. | générateur sans dépendance |
| `devinette` | Pose une devinette. | ok |
| `double-de` | Deux des. | générateur sans dépendance |
| `emoji` | Donne un emoji au hasard. | ok |
| `equipe` | Sépare des noms en deux équipes. | ok |
| `equipe-nom` | Nom d équipe aléatoire. | générateur sans dépendance |
| `evenement` | Idee d evenement. | générateur sans dépendance |
| `film` | Propose un film au hasard. | ok |
| `horoscope` | Horoscope du jour, pour rire. | générateur sans dépendance |
| `humeur` | Humeur du bot. | générateur sans dépendance |
| `lancer` | Lance un objet virtuel. | générateur sans dépendance |
| `livre` | Livre au hasard. | générateur sans dépendance |
| `loto` | Tire six numeros au hasard. | générateur sans dépendance |
| `melange` | Melange une liste. | ok |
| `melanger` | Mélange une liste. | ok |
| `musique` | Propose un style musical au hasard. | ok |
| `nom-de-code` | Nom de code aléatoire. | générateur sans dépendance |
| `nombre` | Tire un nombre au hasard. | ok |
| `note` | Note un message ou une idee sur 10. | ok |
| `objectif` | Objectif de communaute. | générateur sans dépendance |
| `pari` | Pari virtuel sans argent reel. | générateur sans dépendance |
| `payer` | Transfère des pièces à un membre. | ok |
| `pays` | Pays au hasard. | générateur sans dépendance |
| `pfc` | Pierre, feuille, ciseaux contre le bot. | ok |
| `piece` | Lance une piece. | ok |
| `pile-face` | Alias de la piece. | générateur sans dépendance |
| `pileouface` | Pile ou face. | générateur sans dépendance |
| `prenom` | Prenom aléatoire. | générateur sans dépendance |
| `punition` | Une punition ludique. | générateur sans dépendance |
| `quote` | Affiche une citation courte. | ok |
| `riche` | Affiche les plus gros soldes du serveur. | ok |
| `roue` | Tourne une roue de couleurs. | générateur sans dépendance |
| `roulette` | Roulette russe sans danger. | ok |
| `signe-zodiaque` | Donne un signe du zodiaque au hasard. | ok |
| `solde` | Affiche ton solde ou celui d un membre. | ok |
| `sondage-idee` | Idee de sondage. | générateur sans dépendance |
| `sort` | Lance un sort imaginaire. | ok |
| `tirage-au-sort` | Tire un nom au hasard dans une liste. | ok |
| `triple-de` | Trois des. | générateur sans dépendance |

## Administration (54)

| Commande | Description | Type |
|---|---|---|
| `aide-annonces` | Aide sur les annonces. | page d'information |
| `aide-logs` | Aide sur les logs. | page d'information |
| `aide-roles-temp` | Aide sur les rôles temporaires. | page d'information |
| `annonce` | Envoie une annonce dans le salon courant. | action à vérifier |
| `boutique-ajouter` | Ajoute un article à la boutique. | action à vérifier |
| `cacher` | Cache le salon courant pour les membres. | ok |
| `comment-configurer` | Comment configurer le serveur. | page d'information |
| `config` | Ouvre le menu de configuration du serveur. | action à vérifier |
| `couleur-role` | Change la couleur d'un rôle. | action à vérifier |
| `couper-module` | Comment couper un module. | page d'information |
| `createchannel` | Crée un salon textuel. | ok |
| `createrole` | Crée un rôle sur le serveur. | ok |
| `creer-role` | Crée un rôle. | ok |
| `creer-salon` | Crée un salon textuel. | ok |
| `delchannel` | Supprime le salon courant. | action à vérifier |
| `delrole` | Supprime un rôle du serveur. | ok |
| `diagnostic-serveur` | Comment diagnostiquer un serveur. | page d'information |
| `embed` | Envoie un embed avec un titre et un texte. | action à vérifier |
| `epingler` | Epingle un message par son identifiant. | ok |
| `etat-modules` | Quels modules sont actifs. | page d'information |
| `guide-logs` | Quoi journaliser. | page d'information |
| `guide-roles` | Conseils pour organiser les rôles. | page d'information |
| `guide-salons` | Conseils pour organiser les salons. | page d'information |
| `montrer` | Rend le salon courant visible pour les membres. | ok |
| `ou-est-le-panneau` | Ou trouver le panneau admin. | page d'information |
| `partenariat` | Texte type pour une demande de partenariat. | action à vérifier |
| `prefixe` | Change le prefixe des commandes sur ce serveur. | action à vérifier |
| `pseudo` | Change le pseudo d un membre. | ok |
| `reglement` | Affiche le reglement du serveur. | page d'information |
| `renamechannel` | Renomme le salon courant. | ok |
| `renamerole` | Renomme un rôle. | ok |
| `renommer-role` | Renomme un rôle. | action à vérifier |
| `renommer-salon` | Renomme le salon courant. | ok |
| `responsable` | Affiche qui doit valider la configuration du serveur. | action à vérifier |
| `role-temporaire` | Attribue un rôle pour une durée limitée. | action à vérifier |
| `roleadd` | Ajoute un rôle à un membre. | ok |
| `rolecolor` | Change la couleur d un rôle. | action à vérifier |
| `roledel` | Retire un rôle à un membre. | ok |
| `rolehoist` | Affiche ou masque un rôle séparément dans la liste. | ok |
| `rolemention` | Autorise ou interdit la mention d un rôle. | ok |
| `rolemenu` | Publie un menu de rôles a reaction dans le salon. | générateur sans dépendance |
| `rolemenu-aide` | Aide sur les menus de rôles. | page d'information |
| `roles-reaction` | Comment fonctionnent les rôles à réaction. | page d'information |
| `salon-temporaire` | Crée un salon vocal temporaire. | ok |
| `say` | Fait parler le bot dans le salon. | action à vérifier |
| `settopic` | Definit la description du salon courant. | ok |
| `sondage` | Lance un sondage oui ou non avec reactions. | action à vérifier |
| `sujet` | Change le sujet du salon. | ok |
| `supprimer-role` | Supprime un rôle. | action à vérifier |
| `supprimer-salon` | Supprime le salon courant. | ok |
| `temprole` | Donne un rôle pour une durée limitee, retire automatiquement. | ok |
| `verifier-accueil` | Comment tester l accueil. | page d'information |
| `verifier-journal` | Comment tester le journal. | page d'information |
| `voir-journal` | Ou voir le journal du serveur. | page d'information |

## Moderation (38)

| Commande | Description | Type |
|---|---|---|
| `afficher` | Rend le salon visible. | ok |
| `avertir` | Ajoute un avertissement a un membre. | ok |
| `avertir2` | Avertit un membre et l enregistre au dossier. | ok |
| `avertissements` | Liste les avertissements d un membre. | action à vérifier |
| `ban` | Bannit un membre du serveur. | ok |
| `banlist` | Liste les membres bannis du serveur. | action à vérifier |
| `clean` | Supprime les derniers messages du salon. | action à vérifier |
| `clearwarns` | Efface les avertissements d un membre. | ok |
| `comment-signaler` | Explique comment signaler un membre. | page d'information |
| `debannir` | Retire un bannissement par identifiant. | ok |
| `dernieres-sanctions` | Affiche les dernières sanctions du serveur. | action à vérifier |
| `deverrouiller` | Rend l ecriture aux membres. | ok |
| `exclusion-temp` | Exclut temporairement un membre. | ok |
| `fin-exclusion` | Retire une exclusion temporaire. | ok |
| `garde` | Mentionne les règles à respecter. | page d'information |
| `info-sanction` | Explique les sanctions possibles. | page d'information |
| `kick` | Expulse un membre du serveur. | ok |
| `lock` | Empeche les membres d ecrire dans le salon. | action à vérifier |
| `masquer` | Cache le salon aux membres. | ok |
| `mode-lent` | Regle le mode lent du salon. | ok |
| `modpanel` | Ouvre le panneau de sanctions rapides. | action à vérifier |
| `mute` | Rend un membre muet pendant un nombre de minutes. | ok |
| `nettoyer` | Supprime des messages. | ok |
| `procedure-ban` | Procedure de bannissement. | page d'information |
| `procedure-signalement` | Procedure de signalement. | page d'information |
| `procedure-unban` | Procedure de debannissement. | page d'information |
| `purge` | Supprime un nombre de messages dans le salon. | action à vérifier |
| `recidive` | Explique la recidive. | page d'information |
| `renvoyer` | Expulse un membre. | ok |
| `role` | Ajoute un rôle à un membre. | ok |
| `sanctions-recentes` | Dernieres sanctions du serveur. | action à vérifier |
| `slowmode` | Regle le mode lent du salon en secondes. | action à vérifier |
| `softban` | Bannit puis debannit aussitot pour effacer les messages. | ok |
| `tempmute` | Rend un membre muet pendant un nombre de minutes. | ok |
| `unban` | Leve le bannissement d un identifiant. | action à vérifier |
| `unlock` | Rouvre le salon a tous les membres. | action à vérifier |
| `unmute` | Retire le mode muet (timeout) d un membre. | action à vérifier |
| `verrouiller` | Empeche les membres d ecrire. | ok |

## Serveur (14)

| Commande | Description | Type |
|---|---|---|
| `aide-vocal` | Aide sur les salons vocaux. | page d'information |
| `boosts` | Niveau de boost et nombre de boosters. | ok |
| `emojis` | Liste et compte les emojis du serveur. | ok |
| `liste-roles` | Liste les rôles du serveur. | ok |
| `membres` | Compte les membres, bots et membres presents. | ok |
| `roleinfo` | Détails d un rôle par nom ou identifiant. | ok |
| `roles` | Liste les rôles du serveur. | ok |
| `saloninfo` | Informations sur le salon courant ou un salon cite. | ok |
| `salons` | Liste les salons textuels. | ok |
| `salonsvocaux` | Liste les salons vocaux. | ok |
| `serveur` | Informations sur le serveur ou se trouve le bot. | ok |
| `serveuricone` | Affiche l icône du serveur. | ok |
| `statistiques` | Quelles statistiques sont suivies. | page d'information |
| `version` | Version du bot et notes de version. | ok |

## Automod (14)

| Commande | Description | Type |
|---|---|---|
| `aide-antiraid` | Aide sur l antiraid. | page d'information |
| `aide-automod` | Aide sur l automod. | page d'information |
| `antiraid-activer` | Active ou coupe l antiraid. | ok |
| `antiraid-etat` | Affiche la protection antiraid. | action à vérifier |
| `antiraid-seuil` | Fixe le seuil d arrivees par minute. | ok |
| `automod` | Active ou coupe la modération automatique : invitations et spam. | ok |
| `automod-etat` | Affiche les règles automod du serveur. | action à vérifier |
| `automod-invitations` | Autorise ou bloque les invitations Discord. | ok |
| `automod-liens` | Autorise ou bloque les liens. | ok |
| `automod-mentions` | Fixe le seuil de mentions par message. | ok |
| `mot-interdit` | Ajoute un mot interdit. | ok |
| `mots-interdits` | Liste les mots interdits. | action à vérifier |
| `regles-antiraid` | Comment fonctionne l antiraid. | page d'information |
| `regles-automod` | Comment fonctionne l automod. | page d'information |

## Owner (13)

| Commande | Description | Type |
|---|---|---|
| `connecteur` | A quoi servent les connecteurs. | page d'information |
| `invitation-bot` | Comment inviter le bot. | page d'information |
| `licence` | Affiche la licence du bot et son plan. | action à vérifier |
| `licence-info` | Affiche la licence et le plan du bot. | action à vérifier |
| `licence-verifier` | Comment verifier une licence. | page d'information |
| `maintenance` | Bascule le bot en maintenance (owner). | générateur sans dépendance |
| `permissions-recommandees` | Permissions a donner au bot. | page d'information |
| `plan-changer` | Comment changer de plan. | page d'information |
| `premium` | Ce que contient l offre premium. | page d'information |
| `relancer-bot` | Comment relancer le bot. | page d'information |
| `restaurer` | Comment restaurer une sauvegarde. | page d'information |
| `sauvegarde` | Comment sauvegarder la configuration. | page d'information |
| `setup` | Etat de la configuration du serveur et prochaines etapes. | action à vérifier |

## Tickets (13)

| Commande | Description | Type |
|---|---|---|
| `aide-formulaires` | Aide sur les formulaires. | page d'information |
| `aide-modmail` | Aide sur le modmail. | page d'information |
| `aide-tickets` | Aide sur les tickets. | page d'information |
| `close` | Ferme le ticket du salon courant. | action à vérifier |
| `comment-ticket` | Explique comment ouvrir un ticket. | page d'information |
| `guide-tickets` | Configurer les tickets. | page d'information |
| `qui-contacter` | Qui contacter selon le besoin. | page d'information |
| `ticket` | Ouvre un salon prive de support pour toi. | ok |
| `ticket-ajouter` | Ajoute un membre au ticket courant. | ok |
| `ticket-fermer2` | Ferme le ticket courant et l archive. | ok |
| `ticket-renommer` | Renomme le ticket courant. | ok |
| `ticket-retirer` | Retire un membre du ticket courant. | ok |
| `tickets-ouverts` | Liste les tickets ouverts. | action à vérifier |

## Membres (11)

| Commande | Description | Type |
|---|---|---|
| `avatar` | Affiche l avatar d un membre. | ok |
| `banniere` | Affiche la bannière de profil d un membre. | ok |
| `id` | Donne l identifiant d un membre. | ok |
| `joinedat` | Date d arrivee d un membre. | ok |
| `ma-fiche` | Résume ton activité enregistrée sur ce serveur. | ok |
| `mesdroits` | Affiche tes permissions dans ce salon. | ok |
| `monavatar` | Affiche ton avatar. | ok |
| `monid` | Donne ton identifiant Discord. | ok |
| `permissions` | Permissions d un membre dans le serveur. | ok |
| `userage` | Age du compte Discord d un membre. | ok |
| `utilisateur` | Fiche d un membre. | ok |

## Accueil (6)

| Commande | Description | Type |
|---|---|---|
| `autorole` | Attribue automatiquement un rôle aux nouveaux membres. | ok |
| `bienvenue` | Regle le texte de bienvenue. Variables : {membre} et {serveur}. | ok |
| `bienvenue-test` | Teste le message de bienvenue sur toi. | action à vérifier |
| `bonnes-pratiques` | Bonnes pratiques de modération. | page d'information |
| `guide-bienvenue` | Configurer le message de bienvenue. | page d'information |
| `rappel-regles` | Rappelle les règles principales. | page d'information |

## Activite (5)

| Commande | Description | Type |
|---|---|---|
| `modstats` | Statistiques de modération du serveur. | ok |
| `niveau` | Affiche le niveau et l expérience d un membre. | ok |
| `stats` | Statistiques du service et de la licence. | ok |
| `stats-messages` | Classement des membres les plus actifs. | ok |
| `topniveau` | Classement des membres les plus actifs. | ok |

## Tirages (1)

| Commande | Description | Type |
|---|---|---|
| `giveaway` | Lance un tirage au sort avec une durée. | action à vérifier |
