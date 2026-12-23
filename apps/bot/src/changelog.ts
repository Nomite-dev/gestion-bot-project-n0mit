/** Version publique du bot et notes associees. Toute mise a jour ajoute une entree en tete. */
export const VERSION = '0.6.0';

export interface ReleaseNote {
  version: string;
  date: string;
  titre: string;
  points: string[];
}

export const CHANGELOG: ReleaseNote[] = [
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
    titre: 'RÃ©fÃ©rentiel et garde-fous catalogue',
    points: [
      'RÃ©fÃ©rentiel des commandes recalÃ© sur les 415 commandes natives, les 12 catÃ©gories, les permissions, les statuts et les alias canoniques.',
      'Garde-fous Vitest dÃ©diÃ©s sur les compteurs slash 435 / 223 / 23, la liste figÃ©e des 23 commandes ignorÃ©es et lâintÃ©gritÃ© des alias.',
      'ContrÃ´le de cohÃ©rence du rÃ©fÃ©rentiel, de la couverture de lâaide et des limites de 25 sous-commandes par parent.',
      'Aucune nouvelle commande slash, aucune nouvelle migration et aucune rÃ©Ã©criture globale des fichiers sensibles.'
    ],
  },
  {
    version: '0.3.13',
    date: '2026-12-22',
    titre: 'AutocomplÃ©tion bornÃ©e des commandes clÃ©s',
    points: [
      'Handlers dâautocomplÃ©tion bornÃ©s Ã  25 choix et 800 ms sur les rÃ´les, tags, identifiants de sanctions et tickets, noms de modules, suggestions et sondages.',
      'Repli propre sur liste vide en cas de dÃ©lai dÃ©passÃ©, dâerreur de source ou dâinteraction expirÃ©e ; aucune exception ne remonte au routeur Discord.',
      'Options autocomplÃ©tÃ©es dÃ©clarÃ©es dans les payloads slash existants sans nouvelle commande : compteurs 435 / 223 / 23 inchangÃ©s et 25 migrations inchangÃ©es.',
      'Tests Vitest dÃ©diÃ©s sur filtrage, dÃ©duplication, bornage, timeout, erreurs et routage des interactions.'
    ],
  },
  {
    version: '0.3.12',
    date: '2026-12-22',
    titre: 'Menus contextuels : actions de modÃ©ration modulaires et contrÃ´lÃ©es',
    points: [
      'Quatre nouveaux menus contextuels : Dossier membre, Avertir (membre) et Signaler le message, Supprimer et avertir (message), en plus des quatre menus de lecture existants.',
      'ContrÃ´les de permissions Discord (ModÃ©rer les membres, GÃ©rer les messages) et de hiÃ©rarchie avant toute action : cible non bot, non propriÃ©taire, diffÃ©rente de lâauteur et strictement sous le rÃ´le le plus haut du modÃ©rateur.',
      'Actions tracÃ©es : lecture bornÃ©e du dossier de sanctions hors sanctions rÃ©voquÃ©es, avertissement enregistrÃ© au casier, signalement inscrit au journal dâaudit et transmis au salon de journalisation configurÃ©.',
      'Huit menus contextuels au total (4 membre / 4 message), sous les limites Discord sÃ©parÃ©es de 5 par type ; aucune nouvelle commande slash (435 / 223 / 23), aucune migration Prisma.',
    ],
  },
  {
    version: '0.3.11',
    date: '2026-12-22',
    titre: 'Sharding : branchement du garde-fou et partition des Ã©tats mÃ©moire P0',
    points: [
      'ShardIsolationGuard et shardOwnershipForGuild branchÃ©s sur le relais dâÃ©vÃ©nements Partenariats, les balayages de rÃ´les temporaires, les minuteurs giveaways, la reprise des sondages et les Ã©vÃ©nements ciblÃ©s du bot.',
      'Balayage de rÃ©tention global limitÃ© au shard coordinateur (shard 0) en multi-shard, avec repli explicite et testable en mode single (shardCount = 1 par dÃ©faut).',
      'Ãtats mÃ©moire P0 bornÃ©s et partitionnÃ©s par shardId et guildId : anti-spam automod, compteurs et mode raid anti-raid, onboarding en attente ; contrÃ´le de cohÃ©rence sans valeur ni secret exposÃ©.',
      'Tests Vitest dÃ©diÃ©s sur logique pure et faux contexte dâexÃ©cution ; aucune nouvelle commande slash (435 / 223 / 23), aucune migration.',
    ],
  },
  {
    version: '0.3.10',
    date: '2026-12-22',
    titre: 'Sharding : inventaire des Ã©tats mÃ©moire et garde-fou dâisolation par shard',
    points: [
      'Garde-fou dâisolation ShardIsolationGuard et shardOwnershipForGuild : dÃ©cision pure single, owned, foreign-shard ou invalid-guild, sans exception, avec exÃ©cution conditionnelle par guild.',
      'Inventaire dÃ©taillÃ© des Ã©tats mÃ©moire Ã  externaliser vers PostgreSQL/Redis avant le multi-shard : minuteurs, compteurs anti-raid, sessions HTTP, caches et disjoncteurs.',
      'Variables SHARD_COUNT et SHARD_IDS documentÃ©es avec repli sÃ»r en mode single ; aucune nouvelle commande slash (435 / 223 / 23), aucune migration.',
      'Tests Vitest dÃ©diÃ©s sur le routage, lâisolation, le filtrage des guildes et lâabsence dâexÃ©cution sur un shard Ã©tranger.'
    ],
  },
  {
    version: '0.3.9',
    date: '2026-12-22',
    titre: 'SÃ©curitÃ© continue : rotation idempotente, journaux et permissions durcis',
    points: [
      'RÃ©-chiffrement idempotent BOT_ENCRYPTION_KEY via reencryptSecret et procÃ©dure de rotation complÃ©tÃ©e sans exposition des secrets.',
      'Journal dâaudit et logger structurÃ© : masquage des clÃ©s sensibles et assainissement des chaÃ®nes (Bearer, URL avec identifiants, jetons prÃ©fixÃ©s).',
      'Limiteur POST bornÃ© en mÃ©moire, cookie CSRF encodÃ© et validÃ©, permissions dâinvitation sans Administrateur, MentionEveryone ni ManageWebhooks.',
      'Tests Vitest dÃ©diÃ©s ; aucune nouvelle commande slash (435 / 223 / 23), aucune migration.'
    ],
  },
  {
    version: '0.3.8',
    date: '2026-12-22',
    titre: 'Intents privilÃ©giÃ©s : alerte claire dans le journal et le panneau',
    points: [
      'SynthÃ¨se des intents Message Content et Server Members rÃ©ellement accordÃ©s, exposÃ©e dans /health et reprise par le rÃ©sumÃ© partagÃ© avec le panneau et les commandes.',
      'Le panneau affiche une alerte explicite et le statut OpÃ©rationnel avec avertissements quand un intent manque, avec les consÃ©quences et les bots concernÃ©s.',
      'Journal de dÃ©marrage : message prÃ©cis pour chaque intent refusÃ©, Ã©chec dâenvoi aux propriÃ©taires journalisÃ© sans Ãªtre masquÃ©, absence de propriÃ©taire joignable signalÃ©e.',
      'Documentation de vÃ©rification Discord complÃ©tÃ©e ; aucune nouvelle commande slash (435 / 223 / 23), aucune migration, tests Vitest dÃ©diÃ©s.'
    ],
  },
  {
    version: '0.3.7',
    date: '2026-12-22',
    titre: 'RGPD : purge serveur complÃ©tÃ©e et liens lÃ©gaux dans /infos',
    points: [
      'Purge GuildDelete Ã©tendue aux recours et notes de sanctions, Ã©vÃ©nements de tickets, actions anti-raid, Ã©critures Ã©conomiques et compteurs de dossiers, sans migration.',
      'Export membre enrichi des recours de sanctions ; suppression et anonymisation complÃ©tÃ©es pour les recours et les tickets pris en charge.',
      'Commande /infos : liens directs vers ConfidentialitÃ© et Conditions via PUBLIC_URL, sans nouvelle commande ni changement des compteurs slash 435 / 223 / 23.',
      'Tests Vitest dÃ©diÃ©s sur la rÃ©tention planifiÃ©e, la purge serveur, les liens lÃ©gaux et lâabsence de mojibake UTF-8.'
    ],
  },
  {
    version: '0.3.6',
    date: '2026-12-21',
    titre: 'DeuxiÃ¨me lot de contrÃ´le des actions rÃ©elles et hygiÃ¨ne des commandes',
    points: [
      'VÃ©rification et documentation de huit commandes Ã  action rÃ©elle supplÃ©mentaires (retrait de timeout, embed, sondage, rÃ´les, rÃ´le temporaire, liste des bannis), sans nouvelle commande slash.',
      'Alias historiques couleur-role, renommer-role et supprimer-role confirmÃ©s vers leur handler canonique unique ; registre sans doublon ni conflit et plan slash stable Ã  435 disponibles, 223 uniques et 23 ignorÃ©es.',
      'Tests Vitest dÃ©diÃ©s et contrÃ´les explicites dâabsence de mojibake UTF-8 et de collision dâalias.'
    ],
  },
  {
    version: '0.3.5',
    date: '2026-12-21',
    titre: 'Export bornÃ© du rapport de modÃ©ration et contrÃ´le des actions rÃ©elles',
    points: [
      'Sous-commande /dossiers rapport : nouvelle option facultative format (texte par dÃ©faut, compact ou CSV), toujours bornÃ©e Ã  1 800 caractÃ¨res et sans nouvelle commande slash.',
      'Export CSV structurÃ© par modÃ©rateur et type, avec neutralisation des cellules commenÃ§ant par un caractÃ¨re de formule et note explicite des modÃ©rateurs non affichÃ©s.',
      'Documentation et tests Vitest dÃ©diÃ©s sur un sous-ensemble ciblÃ© de commandes Ã  action rÃ©elle (verrouillage, purge, mode lent, envoi de message, dÃ©bannissement).',
    ],
  },
  {
    version: '0.3.4',
    date: '2026-12-21',
    titre: 'Rapport de modÃ©ration rÃ©utilisable par pÃ©riode',
    points: [
      'Nouvelle sous-commande /dossiers rapport : synthÃ¨se texte copiable des sanctions par pÃ©riode (24 heures, 7, 30, 90 jours ou tout lâhistorique), avec filtre facultatif sur un modÃ©rateur.',
      'Rapport bornÃ© Ã  1 800 caractÃ¨res, calcul agrÃ©gÃ© Ã  la demande sans minuterie ; dÃ©tail complet par type, top 10 des modÃ©rateurs et mention explicite des modÃ©rateurs non affichÃ©s.',
      'Aucune nouvelle commande slash : la sous-commande est rattachÃ©e au parent existant dossiers et le plan reste Ã  435 disponibles, 223 uniques et 23 ignorÃ©es ; tests Vitest dÃ©diÃ©s.',
    ],
  },
  {
    version: '0.3.3',
    date: '2026-12-21',
    titre: 'Statistiques de modÃ©ration par modÃ©rateur et pÃ©riode',
    points: [
      'Commande /dossiers stats : rÃ©sumÃ© lÃ©ger des sanctions par modÃ©rateur et par pÃ©riode (24 heures, 7, 30, 90 jours ou tout lâhistorique), avec filtre facultatif sur un modÃ©rateur.',
      'Calcul agrÃ©gÃ© unique Ã  la demande, sans minuterie ni boucle de fond ; affichage plafonnÃ© aux 10 modÃ©rateurs les plus actifs, avec total et nombre de modÃ©rateurs complets.',
      'Aucune nouvelle commande slash : la sous-commande est rattachÃ©e au parent existant dossiers et le plan reste Ã  435 disponibles, 223 uniques et 23 ignorÃ©es ; tests Vitest dÃ©diÃ©s.',
    ],
  },
  {
    version: '0.3.2',
    date: '2026-12-21',
    titre: 'Garde-fou anti-farm des sondages et stabilitÃ© slash',
    points: [
      'Sondages : garde-fou anti-farm et de statut bornÃ©, sans minuterie ni boucle : vÃ©rification du cycle de vie rÃ©el (planifiÃ©, actif, terminÃ©, annulÃ©), de lâoption, de lâunicitÃ© du votant, des doublons et dâun cooldown court par membre et par sondage.',
      'Suivi mÃ©moire limitÃ© Ã  500 entrÃ©es avec Ã©viction des plus anciennes ; un vote sur un sondage expirÃ© est refusÃ© et le statut est clÃ´turÃ©.',
      'VÃ©rification slash : outils-finance et outils-nombres restent documentÃ©s dans les 23 commandes ignorÃ©es, calculs Ã©tant dÃ©jÃ  Ã  25/25 sous-commandes ; les tests dÃ©diÃ©s confirment que le total ne remonte pas.',
    ],
  },
  {
    version: '0.3.1',
    date: '2026-12-21',
    titre: 'Rappels bornÃ©s et contrÃ´le des parents slash',
    points: [
      'Nouveau module isolÃ© rappels : commande /outils-dates rappel pour crÃ©er, lister ou annuler des rappels personnels, avec un maximum de 25 rappels actifs par serveur, 5 par membre, une durÃ©e bornÃ©e de 30 secondes Ã  7 jours et un texte limitÃ© Ã  280 caractÃ¨res.',
      'Persistance dans les rÃ©glages de module sans migration Prisma ; une seule minuterie rÃ©armÃ©e par serveur, reprise au dÃ©marrage et retrait des rappels Ã©chus ou en Ã©chec pour Ã©viter toute boucle infinie.',
      'ContrÃ´le de cohÃ©rence des parents slash outils-finance, outils-dates et outils-nombres : outils-dates devient publiÃ© via la sous-commande rappel, les 23 commandes ignorÃ©es restent documentÃ©es sous le seuil de 30, et des tests Vitest dÃ©diÃ©s couvrent rappels et cohÃ©rence.',
    ],
  },
  {
    version: '0.3.0',
    date: '2026-12-21',
    titre: 'Catalogue slash allÃ©gÃ© et suggestions enrichies',
    points: [
      'Catalogue slash : regroupement des commandes outils orphelines sous les parents outils-finance, outils-dates et outils-nombres, faisant repasser les commandes ignorÃ©es sous 30 sans retirer lâaccÃ¨s prÃ©fixe ni les alias.',
      'Suggestions : nouveau statut Â« en cours Â», commande /suggestions commenter pour associer un commentaire et un statut Ã  une suggestion, mise Ã  jour de lâembed publiÃ© et garde-fou anti-farm (doublons rÃ©cents et cooldown par auteur).',
      'Tests Vitest dÃ©diÃ©s au regroupement slash et au cycle statut/commentaire/anti-farm des suggestions.',
    ],
  },
  {
    version: '0.2.9',
    date: '2026-12-21',
    titre: 'Salons vocaux temporaires et garde ciblÃ©e AntiRaid',
    points: [
      'Nouveau module isolÃ© vocal-temp : rejoindre un salon hub crÃ©e automatiquement un salon vocal temporaire au nom du membre, avec limite de places, modÃ¨le de nom configurable, suppression automatique aprÃ¨s 60 s de vide, durÃ©e maximale de 12 h et rÃ©serve bornÃ©e Ã  50 salons.',
      'Garde ciblÃ©e AntiRaid : dÃ©tection et alerte de crÃ©ation/modification de webhooks, rÃ´les et salons avec permissions ou overwrites dangereux, liste blanche existante, mode alerte ou sÃ©curisÃ© avec retrait des rÃ´les dangereux (dÃ©sactivable, compatible simulation).',
      'Commandes /vocal-temp configurer, statut, desactiver, nettoyer et /antiraid garde ; tests Vitest dÃ©diÃ©s aux Ã©tats vocaux et Ã  la classification des Ã©vÃ©nements sensibles.',
    ],
  },
  {
    version: '0.2.8',
    date: '2026-12-21',
    titre: 'Transcripts de tickets, prise en charge, starboard et correctif /verification-arrivee',
    points: [
      'Tickets : gÃ©nÃ©ration et envoi dâun transcript texte bornÃ© (100 messages, 20 000 caractÃ¨res) Ã  la fermeture, secrets masquÃ©s, conservation RGPD 1 Ã  90 jours (30 par dÃ©faut) et purge planifiÃ©e toutes les 6 heures.',
      'Tickets : prise en charge par le staff (/tickets prendre) et libÃ©ration (/tickets liberer), rÃ©attribution possible par un gestionnaire et Ã©vÃ©nements journalisÃ©s.',
      'Nouveau module communautaire isolÃ© starboard : seuil 1 Ã  20 Ã©toiles (3 par dÃ©faut), emoji configurable, anti-farm (bots, auto-Ã©toiles, doublons) et commandes de configuration, statut et retrait.',
      'Correctif de collision : la commande du module de vÃ©rification devient /verification-arrivee pour ne plus Ãªtre ignorÃ©e face Ã  la commande historique /verification.',
    ],
  },
  {
    version: '0.2.7',
    date: '2026-12-21',
    titre: 'Journaux multi-salons, modes simulation et vÃ©rification Ã  lâarrivÃ©e',
    points: [
      'Journaux routÃ©s par catÃ©gorie (modÃ©ration, messages, membres, vocal) avec salon dÃ©diÃ© ou repli sur le salon gÃ©nÃ©ral, garde anti-boucle et purge bornÃ©e configurable de 7 Ã  365 jours.',
      'Mode simulation (dry-run) sur Automod et AntiRaid : dÃ©tections et actions journalisÃ©es [SIMULATION] sans suppression, rÃ´le, exclusion ni incident rÃ©el.',
      'Socle persistant de vÃ©rification Ã  lâarrivÃ©e : bouton ou rÃ´le temporaire, validation par le membre, expiration rattrapÃ©e au redÃ©marrage et expulsion optionnelle.',
      'Tests Vitest dÃ©diÃ©s routage journaux, anti-boucle, purge bornÃ©e, dry-run et vÃ©rification persistante.',
    ],
  },
  {
    version: '0.2.6',
    date: '2026-12-21',
    titre: 'Cas de modÃ©ration numÃ©rotÃ©s, expirations rattrapÃ©es et socle de recours',
    points: [
      'NumÃ©rotation de cas par serveur (#1, #2â¦) avec compteur atomique, reprise des sanctions existantes et affichage dans les dossiers.',
      'Bannissements temporaires persistÃ©s et rattrapage au dÃ©marrage des expirations de bans et de rÃ´les temporaires, avec conservation des entrÃ©es diffÃ©rÃ©es.',
      'Socle de recours rattachÃ© au numÃ©ro de cas : ouverture par le membre, liste et dÃ©cision staff avec rÃ©vocation de la sanction acceptÃ©e.',
      'Tests manquants ping et reglement avec faux contexte et faux stockage, plus non-rÃ©gression UTF-8.',
    ],
  },
  {
    version: '0.2.5',
    date: '2026-12-21',
    titre: 'Panel UTF-8, gestion complÃ¨te des extensions et tri des commandes informatives',
    points: [
      'Encodage UTF-8 garanti : meta charset web, en-tÃªtes JSON charset utf-8 et test Vitest anti-mojibake sources et assets embarquÃ©s.',
      'Extensions manager complÃ¨tes : dÃ©clarer, autoriser, ajouter, activer/dÃ©sactiver, essayer, isoler et retirer, avec garde-fou installed_default et audit de chaque mutation.',
      'Commandes guides et informatives repliÃ©es hors vue principale sans casser les alias ; rÃ©fÃ©rentiel web rÃ©gÃ©nÃ©rÃ© Ã  415 commandes et tests dÃ©diÃ©s.',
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
    titre: 'RGPD, rÃ©tention planifiÃ©e et socle de sharding',
    points: [
      'Balayage de rÃ©tention planifiÃ©, export et suppression/anonymisation des donnÃ©es d un membre via service et routes protÃ©gÃ©es.',
      'Purge complÃ¨te des donnÃ©es de serveur sur GuildDelete, pages publiques ConfidentialitÃ© et Conditions.',
      'Note de conception sharding et premier socle pur pour le routage guild vers shard.',
    ],
  },
  {
    version: '0.2.1',
    date: '2026-12-21',
    titre: 'Alertes modules, intents privilÃ©giÃ©s et hygiÃ¨ne sÃ©curitÃ©',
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
