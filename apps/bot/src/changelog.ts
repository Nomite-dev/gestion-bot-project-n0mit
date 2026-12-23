/** Version publique du bot et notes associees. Toute mise a jour ajoute une entree en tete. */
export const VERSION = '0.7.0';

export interface ReleaseNote {
  version: string;
  date: string;
  titre: string;
  points: string[];
}

export const CHANGELOG: ReleaseNote[] = [
  {
    version: '0.7.0',
    date: '2026-12-23',
    titre: 'Release 0.7.0 : regles conditionnelles, macros staff, annonces, reputation et autodiagnostic (V2-124 a V2-128)',
    points: [
      'Regles d automatisation conditionnelles (V2-124) : conditions combinables all/any sur neuf faits, onze operateurs, negation, priorite, cooldown avec retryAt, plan dry-run sans action reelle, masquage strict des secrets et des mentions de masse, apercu Components V2 borne a 4000 caracteres avec repli embed.',
      'Macros staff reutilisables (V2-125) : variables a moustache autorisees, echappement et neutralisation des mentions, validation, rendu borne a 1900 caracteres, quatre macros predefinies et apercu Components V2 avec repli embed.',
      'Planificateur d annonces et rappels dedupliques (V2-126) : cle de deduplication stable, controle des permissions par salon, calcul de la prochaine occurrence, masquage des textes et apercu Components V2 avec repli embed.',
      'Reputation membre opt-in et recompenses boutique dynamiques (V2-127) : application d evenements, rachat de recompenses, partage des gratifications, masquage des identifiants, cinq regles par defaut et apercu Components V2 avec repli embed.',
      'Self-check interactif par module (V2-128) : seuils d avertissement 250 ms et critique 800 ms, agregation par module, texte Components V2 borne a 4000 caracteres et repli embed.',
      'Invariants conserves : 435 / 223 / 23 commandes slash, 228 groupees, 0 doublon, 25 migrations, 12 emojis Lucide, fichiers coeur bots.ts http.ts packs.ts packs3.ts intacts.',
    ],
  },
  {
    version: '0.6.0',
    date: '2026-12-23',
    titre: 'Release 0.6.0 : supervision et outils staff (V2-119 a V2-121)',
    points: [
      'Centre de sante et incidents (V2-119) : vue web en lecture seule sur /health et un historique de deploiements, seuils de latence 250 ms et 800 ms, detection du cold start sous 120 s, controle des invariants 435 / 223 / 23, 228 groupees, 0 doublon et 12 emojis Lucide, incidents deduits et masquage strict des secrets.',
      'Presets de configuration en dry-run (V2-120) : trois profils prets a l emploi (communaute, staff, association), plan qui ne duplique jamais un element deja actif, garde-fous par profil et previsualisation Components V2 bornee a 4000 caracteres avec repli embed.',
      'Exports d audit masques (V2-121) : CSV a en-tete fixe et JSON stable, identifiants pseudonymises par un sel, mentions, courriels, identifiants numeriques et jetons nettoyes avant serialisation.',
      'Digests staff dedupliques (V2-121) : fenetre de 6 h, 5 entrees maximum, rejets motives et vue Components V2 avec repli embed.',
      '25 migrations inchangees, aucune commande slash ajoutee, les quatre fichiers coeurs restent intacts.',
    ],
  },
  {
    version: '0.5.0',
    date: '2026-12-23',
    titre: 'Release 0.5.0 : vague Components V2 (V2-105 a V2-114)',
    points: [
      'Socle Components V2 (V2-105) : discord.js >= 14.19.0 dans les 21 manifests, sonde version/flag/builders et conteneur type 17 + texte type 10 borne a 4000 caracteres.',
      'Version et statut API (V2-106 / V2-107) : vues ?version et statut API en V2 avec repli embed automatique.',
      'Panneau extensions et aide (V2-108 / V2-109) : conteneurs V2 conservant boutons, selecteurs et pagination existants.',
      'Diagnostics et moderation (V2-110 / V2-111) : statistiques, diagnostic et vues de moderation en V2, masquage strict des secrets.',
      'Tickets et extensions (V2-112) : panneau ticket, tickets ouverts, aide tickets et retours d extension en V2.',
      'Accueil, roles/salons et journal (V2-113) : bienvenue, listes de salons et de roles, guide et test du journal en V2.',
      'Six familles restantes (V2-114) : partenariats, automatisations, economie/boutique, tirages-sondages, niveaux et assistant IA en V2.',
      'Repli garanti : toute vue V2 refusee (code 50035) ou client incompatible reexpedie l embed historique via sendSpecWithV2Fallback, sans perte de bouton ni de modal.',
      'Douze emojis Lucide de la charte en pied de conteneur, synchronisation idempotente verifiee a chaque deploiement.',
      'Release de cloture de la vague V2-105 a V2-114 : 25 migrations et slash 435 / 223 / 23 inchanges, aucune nouvelle commande ni secret.',
    ],
  },
  {
    version: '0.4.0',
    date: '2026-12-23',
    titre: 'Release 0.4.0 : cycle V2-91 a V2-102',
    points: [
      'Assistant IA opt-in BYOK (V2-91) : cle chiffree par serveur, fournisseurs configurables, reponses bornees aux mentions et garde-fous sans exposition de secret.',
      'Execution approuvee (V2-92) : actions sures soumises a validation staff, permissions recontrolees et journal detaille EXECUTED / DENIED / FAILED.',
      'Triage de tickets (V2-93) : triage prive opt-in a l ouverture, contexte borne et filtrage anti-injection avec repli silencieux.',
      'Quotas et persistance (V2-94 / V2-96) : plafonds journaliers de requetes et de tokens par serveur, compteurs persistes dans module_settings, seuils 80 % et 100 %.',
      'Nettoyage ?help (V2-95) : aide bornee et coherente avec les commandes reellement disponibles.',
      'Coffre API et hygiene (V2-98 / V2-99 / V2-100) : cycle de vie des extensions, cles masquees, anciennete et pre-validation sans ecriture ni secret.',
      'Slash-report (V2-101) : diagnostic borne des 23 commandes ignorees, repli prefixe+aide et alias conserves.',
      'Export et audit (V2-102) : export JSON/Markdown de passation sans secret protege session+CSRF et filtre d audit par action, statut et recherche.',
      'Release de cloture du cycle V2-91 a V2-102 : 25 migrations inchangees, slash 435 / 223 / 23, aucune nouvelle commande ni secret.',
    ],
  },
  {
    version: '0.3.30',
    date: '2026-12-22',
    titre: 'Plafonds journaliers de requetes et de tokens IA par serveur',
    points: [
      'Budget journalier par serveur avec plafond de requetes et plafond de tokens estimes, compteur en memoire, coupure automatique au seuil et reinitialisation propre chaque jour sans migration Prisma.',
      'Repli silencieux pour les mentions et le triage automatique, repli explicite pour le triage manuel, sans bloquer le bot ni l ouverture des tickets.',
      'Compteur d usage et etat de coupure exposes dans /api/admin/ai et dans la vue #ia, sans cle API ni contenu sensible.',
      'Triage prive et journal detaille des executions (EXECUTED / DENIED / FAILED) conserves, sans nouvelle commande slash (435 / 223 / 23) ni migration Prisma (25 inchangees).',
      'V2-96 : compteurs journaliers IA persistes dans la table module_settings existante, restauration apres redemarrage Render, repli memoire silencieux, seuils 80 % et 100 % visibles dans /api/admin/ai et la vue #ia, sans migration ni secret.',
    ],
  },
  {
    version: '0.3.29',
    date: '2026-12-22',
    titre: 'Triage IA prive a l ouverture des tickets et journal detaille des executions IA',
    points: [
      'Triage IA prive pour le staff genere a l ouverture d un ticket, strictement opt-in par serveur et desactive sans cle API ou si l option est desactivee.',
      'Contexte borne (historique limite, doublons signales, messages tronques) avec filtrage anti-injection basique, masquage des secrets et repli silencieux en cas d erreur ou de timeout.',
      'Journal d audit detaille des propositions approuvees avec resultats EXECUTED, DENIED et FAILED, motif borne sans cle ni contenu sensible, et aucune fausse reussite.',
      'Vue Assistant IA enrichie : option de triage a l ouverture, triages prives recents et audit des executions, sans nouvelle commande slash (435 / 223 / 23) ni migration Prisma (25 inchangees).',
    ],
  },
  {
    version: '0.3.28',
    date: '2026-12-22',
    titre: 'Execution bornee des propositions IA approuvees et memoire courte des mentions',
    points: [
      'Execution dediee des propositions IA deja validees par le staff, limitee aux actions sures de type reponse de ticket, avec re-controle strict des permissions de l approbateur et de la cible, refus explicite hors perimetre et aucune execution automatique.',
      'Journalisation dediee de chaque tentative d execution ou de refus dans l audit admin sans contenu sensible ni secret.',
      'Memoire de conversation courte pour les mentions du bot par fil ou salon, bornee en duree de vie et en nombre de messages, avec troncature du contexte et exclusion des secrets.',
      'Bouton d execution explicite dans le panneau assistant IA apres approbation, sans nouvelle commande slash ni migration Prisma.',
    ],
  },
  {
    version: '0.3.27',
    date: '2026-12-22',
    titre: 'Assistant IA opt-in BYOK avec garde-fous et validation staff',
    points: [
      'Module assistant IA opt-in BYOK desactive par defaut sans cle API, configuration par serveur (Groq, OpenAI ou compatible https), cle chiffree en base et toujours masquee dans /health, les logs, l audit et le panneau.',
      'Reponses bornees aux mentions du bot (longueur, debit, quota journalier, delai) avec repli silencieux si inactif et repli explicite si fournisseur en erreur ou en timeout.',
      'Triage de ticket pour le staff avec resume, categorie, priorite, reponse suggeree et proposition d action soumise a validation staff explicite, permissions recontrolees et aucune execution automatique.',
      'Vue Assistant IA dediee dans le panneau admin embarque : configuration, triage de ticket et file de propositions a valider ou refuser.',
      'Sans nouvelle commande slash (435 / 223 / 23) ni migration Prisma (25 inchangees).'
    ],
  },
  {
    version: '0.3.26',
    date: '2026-12-22',
    titre: 'Gestion et depannage des salons et roles dans le panneau admin',
    points: [
      'Routes admin protegees session + CSRF pour lister les salons et les roles d un serveur connecte, modifier un salon (nom, sujet, slowmode) et creer ou modifier un role (nom, couleur, position, permissions explicites).',
      'Garde-fous stricts : bornes refusees hors limite (nom 100, sujet 1024, slowmode 21600 secondes, position 250, couleur 0xFFFFFF), permissions Discord et hierarchie controlees, @everyone et roles integres refuses, liste blanche de permissions sans Administrator.',
      'Dry-run sans ecriture ni audit, confirmation explicite obligatoire, repli propre sans faux succes, erreurs Discord mappees et journalisation audit_logs des modifications reelles.',
      'Vue Salons et roles dediee dans le panneau admin embarque : selection du serveur, editeurs de salon et de role, creation de role, dry-run, confirmation et journal d audit recent.',
      'Sans nouvelle commande slash (435 / 223 / 23) ni migration Prisma (25 inchangees).'
    ],
  },
  {
    version: '0.3.25',
    date: '2026-12-22',
    titre: 'Pilotage admin des bannissements multi-serveurs',
    points: [
      'Routes admin protegees session + CSRF pour lister les bannis avec pagination et filtre bornes, bannir et debannir sur les serveurs ou un bot Nomite est connecte.',
      'Controle des permissions Discord et de la hierarchie avant bannissement, motif borne a 300 caracteres, dry-run, resultat detaille par serveur sans faux succes et audit journalise.',
      'Vue Bannissements dediee dans le panneau admin embarque : filtres, liste paginee, formulaires bannir/debannir avec confirmation explicite, resultat par serveur et journal d audit recent.',
      'Sans nouvelle commande slash (435 / 223 / 23) ni migration Prisma (25 inchangees).'
    ],
  },
  {
    version: '0.3.24',
    date: '2026-12-22',
    titre: 'Synchronisation Help et vue Admin Blacklist',
    points: [
      'Help synchronise avec les commandes renforcees V2-82 a V2-85, les menus contextuels V2-76, l autocompletion bornee V2-77, l extension Blacklist et le lien vers /blacklist-doc.',
      'Vue Admin Blacklist dediee dans le panneau embarque : file PENDING avec preuves images bornees, approbation APPROVED, rejet REJECTED, revocation REVOKED, ajout direct, TTL 1 a 180 jours, whitelist avec exemption staff et dry-run.',
      'Garde-fous conserves : session admin, jeton CSRF double-submit sur chaque POST, aucune fuite de secret ni de cle API dans le panneau ou les reponses.',
      'Sans nouvelle commande slash (435 / 223 / 23) ni migration Prisma (25 inchangees).'
    ],
  },
  {
    version: '0.3.23',
    date: '2026-12-22',
    titre: 'Blacklist n0mit API : onboarding et documentation partageable',
    points: [
      'Extension Blacklist n0mit API proposee et fortement recommandee a l arrivee sur un serveur, activee par defaut dans le catalogue, gratuite et hors quota, avec desactivation explicite via /extensions ou le panneau admin.',
      'Documentation complete administrateurs et partenaires accessible depuis le panneau : regles de signalement avec preuves images, securite HMAC-SHA256, timestamp et nonce anti-replay, interdiction d ajout direct par API, validation panel admin uniquement et RGPD.',
      'Route publique partageable /blacklist-doc avec mise en page impression propre et version PDF automatique /blacklist-doc/print, sans aucune fuite de secret ; repli normal si l API est absente.',
      'Sans nouvelle commande slash (435 / 223 / 23) ni migration Prisma (25 inchangees).'
    ],
  },
  {
    version: '0.3.22',
    date: '2026-12-22',
    titre: 'Socle Blacklist anti-raideurs opt-in',
    points: [
      'API externe isolee : soumission uniquement, preuves images bornees (MIME, 5 Mo par fichier, 15 Mo au total, 5 fichiers), authentification dediee, signature HMAC, timestamp, nonce anti-replay et rate-limit.',
      'Decisions reservees au panneau admin : PENDING vers APPROVED ou REJECTED, ajout direct, revocation, dry-run, TTL, whitelist et exemption staff.',
      'Bot opt-in desactive par defaut (enabledByDefault: false), cache BoundedCache avec TTL, repli silencieux si indisponible, donnees minimales RGPD.',
      'Sans nouvelle commande slash (435 / 223 / 23) ni migration Prisma (25 inchangees).'
    ],
  },
  {
    version: '0.3.21',
    date: '2026-12-22',
    titre: 'Qualite reelle du troisieme lot de commandes historiques',
    points: [
      'Boutique-ajouter, couleur-role et bienvenue-test : validation des entrees, lecture et ecriture reelles, erreurs de stockage ou Discord explicites et fin des faux succes.',
      'Giveaway et delchannel : durees et couleurs validees, publication puis enregistrement verifies, suppression programmee avec signalement reel en cas d echec.',
      'Licence, licence-info, config, responsable et repli partenariats : embeds bornes, cles toujours masquees, sources de donnees verifiees et repli explicite sans message fantome.',
      'Sans nouvelle commande slash (435 / 223 / 23) ni migration (25 inchangees).'
    ],
  },
  {
    version: '0.3.20',
    date: '2026-12-22',
    titre: 'Qualite reelle du deuxieme lot de commandes historiques',
    points: [
      'Sanctions recentes et alias dernieres-sanctions : lecture reelle des 15 dernieres sanctions avec total exact, champs bornes et erreur de stockage explicite.',
      'Modpanel : actions du panneau tracees et honnetes, avertissement enregistre uniquement si la base repond, echecs Discord bornes et historique partiel signale.',
      'Mots interdits, tickets ouverts et close : lectures et mises a jour reelles, listes bornees, resolution de ticket testee et fin des faux succes si la base echoue.',
      'Sans nouvelle commande slash (435 / 223 / 23) ni migration (25 inchangees).'
    ],
  },
  {
    version: '0.3.19',
    date: '2026-12-22',
    titre: 'Qualite reelle du premier lot de commandes historiques',
    points: [
      'Nettoyage clean/purge : suppression reelle bornee, erreurs explicites (permissions, messages de plus de 14 jours) et fin des faux succes.',
      'Annonce : publication reelle dans le salon courant, texte borne a 1900 caracteres, echec explicite sans message fantome.',
      'Prefixe : validation 1 a 3 caracteres sans espace et enregistrement serveur avec erreur explicite si le stockage echoue.',
      'Avertissements, automod-etat et antiraid-etat : lecture reelle de la base, dossier borne a 15 sanctions avec total exact, etats explicites ou indisponibles sans valeurs par defaut trompeuses.',
      'Sans nouvelle commande slash (435 / 223 / 23) ni migration (25 inchangees).'
    ],
  },
  {
    version: '0.3.18',
    date: '2026-12-22',
    titre: 'Qualite reelle des commandes de moderation et tickets',
    points: [
      'Retours Discord bornes et exploitables : permissions, hierarchie, cible introuvable, limite de debit et repli generique sans message brut.',
      'Moderation (bannir, renvoyer, debannir, exclusion-temp, fin-exclusion) : echec honnete, aucune sanction enregistree si l action Discord echoue.',
      'Tickets (ticket-ajouter, ticket-retirer, ticket-renommer) : validation de cible, nom assaini, confirmation reelle et erreur claire.',
      'Sans nouvelle commande slash (435 / 223 / 23) ni migration (25 inchangees).'
    ],
  },
  {
    version: '0.3.17',
    date: '2026-12-22',
    titre: 'Pilotage unifie et auditabilite des actions client',
    points: [
      'Contrat partage de pilotage et d audit : agregation bornee de moduleHealth, cacheHealth et du statut de configuration par module.',
      'Masquage des secrets, bornage strict des modules, caches, alertes et entrees d audit, avec repli degrade sans exception.',
      'Validation des roles et permissions, journal borne des actions client privilegiees et lecture protegee /api/pilotage/audit.',
      'Exposition dans /health et le resume panneau/commandes, sans nouvelle commande slash (435 / 223 / 23 inchanges) ni migration (25 inchangees).'
    ],
  },
  {
    version: '0.3.16',
    date: '2026-12-22',
    titre: 'Caches memoire P1 bornes et observabilite des evictions',
    points: [
      'Garde-fou BoundedCache unifie : TTL, taille maximale, eviction LRU et compteurs hits, misses, evictions expirees et evictions par taille.',
      'Branchement cible des caches P1 de bots, reglages, extensions, partenariats et alertes sans reecriture globale ni nouvelle commande slash (435 / 223 / 23 inchanges).',
      'Rapport borne cacheHealth expose dans /health, sans cle ni valeur ni secret, avec totaux et details par cache.',
      'Tests Vitest dedies ; aucune nouvelle migration (25 inchangees).'
    ],
  },
  {
    version: '0.3.15',
    date: '2026-12-22',
    titre: 'Sante bornee des modules et resilience du pilotage',
    points: [
      'Rapport de sante des modules expose dans /health sous moduleHealth : executions, latence bornee, erreurs recentes et modules coupes.',
      'Compteurs par module bornes par une fenetre glissante, un plafond de modules, un plafond de compteurs et une latence maximale, sans message d erreur brut ni secret.',
      'Branchement dans ModuleManager sur les commandes et evenements, fusion multi-bots dans BotRunner et /health, sans nouvelle commande slash (435 / 223 / 23 inchanges).',
      'Tests Vitest dedies et aucune nouvelle migration (25 inchangees).'
    ],
  },
  {
    version: '0.3.14',
    date: '2026-12-22',
    titre: 'Référentiel et garde-fous catalogue',
    points: [
      'Référentiel des commandes recalé sur les 415 commandes natives, les 12 catégories, les permissions, les statuts et les alias canoniques.',
      'Garde-fous Vitest dédiés sur les compteurs slash 435 / 223 / 23, la liste figée des 23 commandes ignorées et l’intégrité des alias.',
      'Contrôle de cohérence du référentiel, de la couverture de l’aide et des limites de 25 sous-commandes par parent.',
      'Aucune nouvelle commande slash, aucune nouvelle migration et aucune réécriture globale des fichiers sensibles.'
    ],
  },
  {
    version: '0.3.13',
    date: '2026-12-22',
    titre: 'Autocomplétion bornée des commandes clés',
    points: [
      'Handlers d’autocomplétion bornés à 25 choix et 800 ms sur les rôles, tags, identifiants de sanctions et tickets, noms de modules, suggestions et sondages.',
      'Repli propre sur liste vide en cas de délai dépassé, d’erreur de source ou d’interaction expirée ; aucune exception ne remonte au routeur Discord.',
      'Options autocomplétées déclarées dans les payloads slash existants sans nouvelle commande : compteurs 435 / 223 / 23 inchangés et 25 migrations inchangées.',
      'Tests Vitest dédiés sur filtrage, déduplication, bornage, timeout, erreurs et routage des interactions.'
    ],
  },
  {
    version: '0.3.12',
    date: '2026-12-22',
    titre: 'Menus contextuels : actions de modération modulaires et contrôlées',
    points: [
      'Quatre nouveaux menus contextuels : Dossier membre, Avertir (membre) et Signaler le message, Supprimer et avertir (message), en plus des quatre menus de lecture existants.',
      'Contrôles de permissions Discord (Modérer les membres, Gérer les messages) et de hiérarchie avant toute action : cible non bot, non propriétaire, différente de l’auteur et strictement sous le rôle le plus haut du modérateur.',
      'Actions tracées : lecture bornée du dossier de sanctions hors sanctions révoquées, avertissement enregistré au casier, signalement inscrit au journal d’audit et transmis au salon de journalisation configuré.',
      'Huit menus contextuels au total (4 membre / 4 message), sous les limites Discord séparées de 5 par type ; aucune nouvelle commande slash (435 / 223 / 23), aucune migration Prisma.',
    ],
  },
  {
    version: '0.3.11',
    date: '2026-12-22',
    titre: 'Sharding : branchement du garde-fou et partition des états mémoire P0',
    points: [
      'ShardIsolationGuard et shardOwnershipForGuild branchés sur le relais d’événements Partenariats, les balayages de rôles temporaires, les minuteurs giveaways, la reprise des sondages et les événements ciblés du bot.',
      'Balayage de rétention global limité au shard coordinateur (shard 0) en multi-shard, avec repli explicite et testable en mode single (shardCount = 1 par défaut).',
      'États mémoire P0 bornés et partitionnés par shardId et guildId : anti-spam automod, compteurs et mode raid anti-raid, onboarding en attente ; contrôle de cohérence sans valeur ni secret exposé.',
      'Tests Vitest dédiés sur logique pure et faux contexte d’exécution ; aucune nouvelle commande slash (435 / 223 / 23), aucune migration.',
    ],
  },
  {
    version: '0.3.10',
    date: '2026-12-22',
    titre: 'Sharding : inventaire des états mémoire et garde-fou d’isolation par shard',
    points: [
      'Garde-fou d’isolation ShardIsolationGuard et shardOwnershipForGuild : décision pure single, owned, foreign-shard ou invalid-guild, sans exception, avec exécution conditionnelle par guild.',
      'Inventaire détaillé des états mémoire à externaliser vers PostgreSQL/Redis avant le multi-shard : minuteurs, compteurs anti-raid, sessions HTTP, caches et disjoncteurs.',
      'Variables SHARD_COUNT et SHARD_IDS documentées avec repli sûr en mode single ; aucune nouvelle commande slash (435 / 223 / 23), aucune migration.',
      'Tests Vitest dédiés sur le routage, l’isolation, le filtrage des guildes et l’absence d’exécution sur un shard étranger.'
    ],
  },
  {
    version: '0.3.9',
    date: '2026-12-22',
    titre: 'Sécurité continue : rotation idempotente, journaux et permissions durcis',
    points: [
      'Ré-chiffrement idempotent BOT_ENCRYPTION_KEY via reencryptSecret et procédure de rotation complétée sans exposition des secrets.',
      'Journal d’audit et logger structuré : masquage des clés sensibles et assainissement des chaînes (Bearer, URL avec identifiants, jetons préfixés).',
      'Limiteur POST borné en mémoire, cookie CSRF encodé et validé, permissions d’invitation sans Administrateur, MentionEveryone ni ManageWebhooks.',
      'Tests Vitest dédiés ; aucune nouvelle commande slash (435 / 223 / 23), aucune migration.'
    ],
  },
  {
    version: '0.3.8',
    date: '2026-12-22',
    titre: 'Intents privilégiés : alerte claire dans le journal et le panneau',
    points: [
      'Synthèse des intents Message Content et Server Members réellement accordés, exposée dans /health et reprise par le résumé partagé avec le panneau et les commandes.',
      'Le panneau affiche une alerte explicite et le statut Opérationnel avec avertissements quand un intent manque, avec les conséquences et les bots concernés.',
      'Journal de démarrage : message précis pour chaque intent refusé, échec d’envoi aux propriétaires journalisé sans être masqué, absence de propriétaire joignable signalée.',
      'Documentation de vérification Discord complétée ; aucune nouvelle commande slash (435 / 223 / 23), aucune migration, tests Vitest dédiés.'
    ],
  },
  {
    version: '0.3.7',
    date: '2026-12-22',
    titre: 'RGPD : purge serveur complétée et liens légaux dans /infos',
    points: [
      'Purge GuildDelete étendue aux recours et notes de sanctions, événements de tickets, actions anti-raid, écritures économiques et compteurs de dossiers, sans migration.',
      'Export membre enrichi des recours de sanctions ; suppression et anonymisation complétées pour les recours et les tickets pris en charge.',
      'Commande /infos : liens directs vers Confidentialité et Conditions via PUBLIC_URL, sans nouvelle commande ni changement des compteurs slash 435 / 223 / 23.',
      'Tests Vitest dédiés sur la rétention planifiée, la purge serveur, les liens légaux et l’absence de mojibake UTF-8.'
    ],
  },
  {
    version: '0.3.6',
    date: '2026-12-21',
    titre: 'Deuxième lot de contrôle des actions réelles et hygiène des commandes',
    points: [
      'Vérification et documentation de huit commandes à action réelle supplémentaires (retrait de timeout, embed, sondage, rôles, rôle temporaire, liste des bannis), sans nouvelle commande slash.',
      'Alias historiques couleur-role, renommer-role et supprimer-role confirmés vers leur handler canonique unique ; registre sans doublon ni conflit et plan slash stable à 435 disponibles, 223 uniques et 23 ignorées.',
      'Tests Vitest dédiés et contrôles explicites d’absence de mojibake UTF-8 et de collision d’alias.'
    ],
  },
  {
    version: '0.3.5',
    date: '2026-12-21',
    titre: 'Export borné du rapport de modération et contrôle des actions réelles',
    points: [
      'Sous-commande /dossiers rapport : nouvelle option facultative format (texte par défaut, compact ou CSV), toujours bornée à 1 800 caractères et sans nouvelle commande slash.',
      'Export CSV structuré par modérateur et type, avec neutralisation des cellules commençant par un caractère de formule et note explicite des modérateurs non affichés.',
      'Documentation et tests Vitest dédiés sur un sous-ensemble ciblé de commandes à action réelle (verrouillage, purge, mode lent, envoi de message, débannissement).',
    ],
  },
  {
    version: '0.3.4',
    date: '2026-12-21',
    titre: 'Rapport de modération réutilisable par période',
    points: [
      'Nouvelle sous-commande /dossiers rapport : synthèse texte copiable des sanctions par période (24 heures, 7, 30, 90 jours ou tout l’historique), avec filtre facultatif sur un modérateur.',
      'Rapport borné à 1 800 caractères, calcul agrégé à la demande sans minuterie ; détail complet par type, top 10 des modérateurs et mention explicite des modérateurs non affichés.',
      'Aucune nouvelle commande slash : la sous-commande est rattachée au parent existant dossiers et le plan reste à 435 disponibles, 223 uniques et 23 ignorées ; tests Vitest dédiés.',
    ],
  },
  {
    version: '0.3.3',
    date: '2026-12-21',
    titre: 'Statistiques de modération par modérateur et période',
    points: [
      'Commande /dossiers stats : résumé léger des sanctions par modérateur et par période (24 heures, 7, 30, 90 jours ou tout l’historique), avec filtre facultatif sur un modérateur.',
      'Calcul agrégé unique à la demande, sans minuterie ni boucle de fond ; affichage plafonné aux 10 modérateurs les plus actifs, avec total et nombre de modérateurs complets.',
      'Aucune nouvelle commande slash : la sous-commande est rattachée au parent existant dossiers et le plan reste à 435 disponibles, 223 uniques et 23 ignorées ; tests Vitest dédiés.',
    ],
  },
  {
    version: '0.3.2',
    date: '2026-12-21',
    titre: 'Garde-fou anti-farm des sondages et stabilité slash',
    points: [
      'Sondages : garde-fou anti-farm et de statut borné, sans minuterie ni boucle : vérification du cycle de vie réel (planifié, actif, terminé, annulé), de l’option, de l’unicité du votant, des doublons et d’un cooldown court par membre et par sondage.',
      'Suivi mémoire limité à 500 entrées avec éviction des plus anciennes ; un vote sur un sondage expiré est refusé et le statut est clôturé.',
      'Vérification slash : outils-finance et outils-nombres restent documentés dans les 23 commandes ignorées, calculs étant déjà à 25/25 sous-commandes ; les tests dédiés confirment que le total ne remonte pas.',
    ],
  },
  {
    version: '0.3.1',
    date: '2026-12-21',
    titre: 'Rappels bornés et contrôle des parents slash',
    points: [
      'Nouveau module isolé rappels : commande /outils-dates rappel pour créer, lister ou annuler des rappels personnels, avec un maximum de 25 rappels actifs par serveur, 5 par membre, une durée bornée de 30 secondes à 7 jours et un texte limité à 280 caractères.',
      'Persistance dans les réglages de module sans migration Prisma ; une seule minuterie réarmée par serveur, reprise au démarrage et retrait des rappels échus ou en échec pour éviter toute boucle infinie.',
      'Contrôle de cohérence des parents slash outils-finance, outils-dates et outils-nombres : outils-dates devient publié via la sous-commande rappel, les 23 commandes ignorées restent documentées sous le seuil de 30, et des tests Vitest dédiés couvrent rappels et cohérence.',
    ],
  },
  {
    version: '0.3.0',
    date: '2026-12-21',
    titre: 'Catalogue slash allégé et suggestions enrichies',
    points: [
      'Catalogue slash : regroupement des commandes outils orphelines sous les parents outils-finance, outils-dates et outils-nombres, faisant repasser les commandes ignorées sous 30 sans retirer l’accès préfixe ni les alias.',
      'Suggestions : nouveau statut « en cours », commande /suggestions commenter pour associer un commentaire et un statut à une suggestion, mise à jour de l’embed publié et garde-fou anti-farm (doublons récents et cooldown par auteur).',
      'Tests Vitest dédiés au regroupement slash et au cycle statut/commentaire/anti-farm des suggestions.',
    ],
  },
  {
    version: '0.2.9',
    date: '2026-12-21',
    titre: 'Salons vocaux temporaires et garde ciblée AntiRaid',
    points: [
      'Nouveau module isolé vocal-temp : rejoindre un salon hub crée automatiquement un salon vocal temporaire au nom du membre, avec limite de places, modèle de nom configurable, suppression automatique après 60 s de vide, durée maximale de 12 h et réserve bornée à 50 salons.',
      'Garde ciblée AntiRaid : détection et alerte de création/modification de webhooks, rôles et salons avec permissions ou overwrites dangereux, liste blanche existante, mode alerte ou sécurisé avec retrait des rôles dangereux (désactivable, compatible simulation).',
      'Commandes /vocal-temp configurer, statut, desactiver, nettoyer et /antiraid garde ; tests Vitest dédiés aux états vocaux et à la classification des événements sensibles.',
    ],
  },
  {
    version: '0.2.8',
    date: '2026-12-21',
    titre: 'Transcripts de tickets, prise en charge, starboard et correctif /verification-arrivee',
    points: [
      'Tickets : génération et envoi d’un transcript texte borné (100 messages, 20 000 caractères) à la fermeture, secrets masqués, conservation RGPD 1 à 90 jours (30 par défaut) et purge planifiée toutes les 6 heures.',
      'Tickets : prise en charge par le staff (/tickets prendre) et libération (/tickets liberer), réattribution possible par un gestionnaire et événements journalisés.',
      'Nouveau module communautaire isolé starboard : seuil 1 à 20 étoiles (3 par défaut), emoji configurable, anti-farm (bots, auto-étoiles, doublons) et commandes de configuration, statut et retrait.',
      'Correctif de collision : la commande du module de vérification devient /verification-arrivee pour ne plus être ignorée face à la commande historique /verification.',
    ],
  },
  {
    version: '0.2.7',
    date: '2026-12-21',
    titre: 'Journaux multi-salons, modes simulation et vérification à l’arrivée',
    points: [
      'Journaux routés par catégorie (modération, messages, membres, vocal) avec salon dédié ou repli sur le salon général, garde anti-boucle et purge bornée configurable de 7 à 365 jours.',
      'Mode simulation (dry-run) sur Automod et AntiRaid : détections et actions journalisées [SIMULATION] sans suppression, rôle, exclusion ni incident réel.',
      'Socle persistant de vérification à l’arrivée : bouton ou rôle temporaire, validation par le membre, expiration rattrapée au redémarrage et expulsion optionnelle.',
      'Tests Vitest dédiés routage journaux, anti-boucle, purge bornée, dry-run et vérification persistante.',
    ],
  },
  {
    version: '0.2.6',
    date: '2026-12-21',
    titre: 'Cas de modération numérotés, expirations rattrapées et socle de recours',
    points: [
      'Numérotation de cas par serveur (#1, #2…) avec compteur atomique, reprise des sanctions existantes et affichage dans les dossiers.',
      'Bannissements temporaires persistés et rattrapage au démarrage des expirations de bans et de rôles temporaires, avec conservation des entrées différées.',
      'Socle de recours rattaché au numéro de cas : ouverture par le membre, liste et décision staff avec révocation de la sanction acceptée.',
      'Tests manquants ping et reglement avec faux contexte et faux stockage, plus non-régression UTF-8.',
    ],
  },
  {
    version: '0.2.5',
    date: '2026-12-21',
    titre: 'Panel UTF-8, gestion complète des extensions et tri des commandes informatives',
    points: [
      'Encodage UTF-8 garanti : meta charset web, en-têtes JSON charset utf-8 et test Vitest anti-mojibake sources et assets embarqués.',
      'Extensions manager complètes : déclarer, autoriser, ajouter, activer/désactiver, essayer, isoler et retirer, avec garde-fou installed_default et audit de chaque mutation.',
      'Commandes guides et informatives repliées hors vue principale sans casser les alias ; référentiel web régénéré à 415 commandes et tests dédiés.',
    ],
  },
  {
    version: '0.2.4',
    date: '2026-12-21',
    titre: 'Second lot de regroupement slash et socle de menus contextuels',
    points: [
      'Neuf nouveaux parents a sous-commandes (moderation, tickets, roles, salons, configuration, protection, economie, calculs, outils texte) pour reduire fortement les commandes slash ignorees.',
      'Socle de menus contextuels membre et message : fiche membre, roles du membre, infos message et citation du message, avec reponses ephemere.',
      'Tests Vitest dedies sur les groupes slash, les comptages et les constructeurs de menus contextuels.',
    ],
  },
  {
    version: '0.2.3',
    date: '2026-12-21',
    titre: 'Jeton invalide isole et premier lot de regroupement slash',
    points: [
      'Bot secondaire au jeton invalide desactive proprement : plus de tentative au redemarrage, statut invalid_token persiste et reprise des autres bots intacte.',
      'Garde-fou memoire par empreinte de jeton et reautorisation uniquement apres remplacement.',
      'Premier lot de regroupement slash en commandes parentes a sous-commandes et test de non-regression sur les comptages global, serveur et ignores.',
    ],
  },
  {
    version: '0.2.2',
    date: '2026-12-21',
    titre: 'RGPD, rétention planifiée et socle de sharding',
    points: [
      'Balayage de rétention planifié, export et suppression/anonymisation des données d un membre via service et routes protégées.',
      'Purge complète des données de serveur sur GuildDelete, pages publiques Confidentialité et Conditions.',
      'Note de conception sharding et premier socle pur pour le routage guild vers shard.',
    ],
  },
  {
    version: '0.2.1',
    date: '2026-12-21',
    titre: 'Alertes modules, intents privilégiés et hygiène sécurité',
    points: [
      'Alertes de module branchees sur webhook ou MP proprietaire optionnel, avec anti-spam et masquage strict des secrets.',
      'Alerte de demarrage etendue aux intents Message Content et Server Members manquants, avec justification de verification Discord.',
      'Permissions d invitation minimales sans Administrateur, rate-limit et CSRF sur les POST du panneau, Dependabot et procedure de rotation des secrets.',
    ],
  },
  {
    version: '0.2.0',
    date: '2026-12-21',
    titre: 'Panel web, connecteurs externes et version enrichie',
    points: [
      'Panel manager web enrichi : extensions par serveur, quotas, essais et erreurs lisibles.',
      'Connecteurs externes SDK branches au runtime : HMAC, timeout 5 s, reponse bornee 64 Kio, disjoncteur et statut approved.',
      'Drapeau EXTERNAL_CONNECTORS_ENABLED_BY_DEFAULT desactive par defaut en production.',
      'Commande version enrichie : revision de deploiement et nouveautes recentes, avec repli sur le changelog embarque.',
      'Correction du mapping de la table XP levels et garde-fou si la migration n est pas appliquee.',
    ],
  },
  {
    version: '0.1.1',
    date: '2026-12-19',
    titre: 'Aide lisible et onboarding',
    points: [
      'Aide sans pagination : une rubrique = une page, lignes compactes, sous-familles dans le menu.',
      'Regroupements : Moderation (sanctions, messages, dossiers), Administration (roles, salons, annonces, configuration), Jeux (hasard, defis, vie du serveur), Outils (conversions, texte, calculs, identifiants, aides).',
      'Onboarding bloquant : MP au proprietaire, relance toutes les 5 minutes, bot en veille jusqu au prefixe.',
      'Commande setup : etat des quatre etapes de configuration.',
      'Accents corriges sur les libelles et les descriptions.',
    ],
  },
  {
    version: '0.1.0',
    date: '2026-12-19',
    titre: 'Base stable',
    points: [
      'Catalogue de 402 commandes, 12 familles, prefixe et slash identiques.',
      'Aide avec accueil par categories, sous-familles et recherche sans accents.',
      'Onboarding : le bot reste en veille tant que le proprietaire n a pas choisi son prefixe.',
      'Moderation avec dossier de sanctions, automod et antiraid persistes en base.',
      'Panneau : vue d ensemble, serveurs, modules, licences, journal, diagnostic et deploiement.',
      'Diagnostic des salons et roles, test du journal en conditions reelles.',
    ],
  },
  {
    version: '0.0.9',
    date: '2026-12-18',
    titre: 'Socle',
    points: ['Connexion Discord stable', 'Licence automatique', 'Prefixe et slash', 'Journal persistant'],
  },
];

export function notesFor(version = VERSION) {
  return CHANGELOG.find((r) => r.version === version) ?? CHANGELOG[0]!;
}
