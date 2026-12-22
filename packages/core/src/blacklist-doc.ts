/**
 * V2-87 - extension Blacklist n0mit API : onboarding, documentation partageable et export impression/PDF.
 * Module pur, sans acces reseau, sans lecture de secret et sans dependance Discord.
 */

export const BLACKLIST_EXTENSION_ID = 'blacklist-n0mit-api';
export const BLACKLIST_EXTENSION_NAME = 'Blacklist n0mit API';
export const BLACKLIST_DOC_PATH = '/blacklist-doc';
export const BLACKLIST_DOC_PRINT_PATH = '/blacklist-doc/print';
export const BLACKLIST_DOC_VERSION = '1.0.0';
export const BLACKLIST_DOC_UPDATED_AT = '2026-12-22';

export type BlacklistExtensionMode = 'ready' | 'fallback' | 'disabled';

export interface BlacklistExtensionViewInput {
  apiConfigured?: boolean;
  enabled?: boolean;
}

export interface BlacklistExtensionView {
  id: string;
  name: string;
  defaultEnabled: true;
  recommendedOnJoin: true;
  enabled: boolean;
  protectionReady: boolean;
  fallbackNormal: boolean;
  mode: BlacklistExtensionMode;
  message: string;
  documentationPath: string;
  disableHint: string;
}

/** Etat lisible de l'extension, sans exposer aucune cle ni aucun secret. */
export function blacklistExtensionView(input: BlacklistExtensionViewInput = {}): BlacklistExtensionView {
  const enabled = input.enabled !== false;
  const apiConfigured = input.apiConfigured === true;
  const mode: BlacklistExtensionMode = !enabled ? 'disabled' : apiConfigured ? 'ready' : 'fallback';
  const message = mode === 'disabled'
    ? 'Extension desactivee explicitement : aucun controle blacklist, le bot reste inchange.'
    : mode === 'ready'
      ? 'Extension active et API configuree : les signalements partenaires peuvent etre soumis.'
      : 'API absente ou non configuree : mode repli normal, aucune erreur et bot inchange.';
  return {
    id: BLACKLIST_EXTENSION_ID,
    name: BLACKLIST_EXTENSION_NAME,
    defaultEnabled: true,
    recommendedOnJoin: true,
    enabled,
    protectionReady: enabled && apiConfigured,
    fallbackNormal: enabled && !apiConfigured,
    mode,
    message,
    documentationPath: BLACKLIST_DOC_PATH,
    disableHint: '/extensions puis bouton Couper Blacklist, ou panneau admin',
  };
}

export interface BlacklistOnboardingField {
  name: string;
  value: string;
  inline: false;
}

/** Champ d'accueil serveur : recommande l'extension a l'arrivee et indique le chemin de desactivation. */
export function blacklistExtensionOnboardingField(publicUrl: string, input: BlacklistExtensionViewInput = {}): BlacklistOnboardingField {
  const view = blacklistExtensionView(input);
  const raw = typeof publicUrl === 'string' ? publicUrl.trim().replace(/\/+$/, '') : '';
  const base = /^https?:\/\//i.test(raw) ? raw : '';
  const url = (base || '') + BLACKLIST_DOC_PATH;
  const fallback = view.mode === 'fallback' ? ' API non configuree : mode repli normal, aucune erreur.' : '';
  return {
    name: '4. Blacklist n0mit API (fortement recommande)',
    value: 'Extension proposee et activee par defaut. Desactivation explicite : ' + view.disableHint + '. Documentation : ' + url + '.' + fallback,
    inline: false,
  };
}

/** Reponse sure du gestionnaire interne : jamais de secret, toujours un repli explicite. */
export function blacklistExtensionAnswer(input = ''): Record<string, unknown> {
  const view = blacklistExtensionView({ apiConfigured: Boolean(process.env.BLACKLIST_API_KEY && process.env.BLACKLIST_API_HMAC_SECRET) });
  return {
    extension: view.id,
    name: view.name,
    mode: view.mode,
    message: view.message,
    documentationPath: view.documentationPath,
    query: String(input || '').slice(0, 120),
  };
}

export interface BlacklistDocRenderOptions {
  print?: boolean;
}

function esc(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const DOC_STYLE = [
  ':root{color-scheme:dark}',
  '*{box-sizing:border-box}',
  'body{margin:0;background:#0e131c;color:#e6ebf5;font:15px/1.65 -apple-system,Segoe UI,Roboto,sans-serif}',
  'main{max-width:960px;margin:0 auto;padding:30px 22px 70px}',
  'header.doc-head{border:1px solid #24324d;background:#121a2b;border-radius:16px;padding:22px;margin-bottom:18px}',
  'h1{font-size:28px;line-height:1.2;margin:0 0 8px}',
  'h2{font-size:20px;margin:0 0 10px}',
  'h3{font-size:16px;margin:16px 0 6px}',
  'p,li{color:#cbd5e1}',
  'a{color:#8fb0ff}',
  '.meta{color:#9fb0d8;font-size:13px;margin:4px 0}',
  '.badges{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}',
  '.badge{border:1px solid #304465;background:#17223a;border-radius:999px;padding:4px 10px;font-size:12px;color:#d6e2ff}',
  '.toc{display:flex;flex-wrap:wrap;gap:8px 14px;margin:14px 0 0;padding:0;list-style:none}',
  '.toc a{text-decoration:none}',
  'section.card{background:#121722;border:1px solid #222b3d;border-radius:14px;padding:18px;margin:16px 0;break-inside:avoid}',
  'table{width:100%;border-collapse:collapse;margin:10px 0;font-size:14px}',
  'td,th{border-bottom:1px solid #222b3d;padding:8px 6px;text-align:left;vertical-align:top}',
  'th{color:#b8c7ea;font-size:12px;text-transform:uppercase;letter-spacing:.04em}',
  'code,pre{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}',
  'code{background:#0b101b;border:1px solid #26324a;border-radius:5px;padding:1px 5px;font-size:13px}',
  'pre{background:#090e18;border:1px solid #26324a;border-radius:10px;padding:12px;overflow:auto;white-space:pre-wrap;word-break:break-word;font-size:13px;color:#dbe5f8}',
  '.callout{border-left:4px solid #d99a2b;background:#211a0d;padding:10px 12px;border-radius:8px;margin:10px 0}',
  '.ok{border-left-color:#2da36f;background:#0d2118}',
  '.btn{display:inline-block;border:1px solid #3d68e0;background:#2447a8;color:#fff;border-radius:9px;padding:10px 14px;font-weight:700;cursor:pointer;font:inherit}',
  '.btn.secondary{background:#172346;border-color:#2b3b68}',
  '.actions{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:14px 0 0}',
  '.foot{color:#8fa1c4;font-size:12px;margin-top:22px}',
  '@media print{',
  '  @page{margin:14mm}',
  '  :root{color-scheme:light}',
  '  body{background:#fff;color:#111;font-size:11.5pt;line-height:1.45}',
  '  main{max-width:none;margin:0;padding:0}',
  '  header.doc-head,section.card{background:#fff;border:1px solid #bbb;border-radius:6px;padding:12px;break-inside:avoid}',
  '  h1{font-size:22pt}h2{font-size:15pt}h3{font-size:12pt}',
  '  p,li,td,th,pre,code,.meta,.foot{color:#111}',
  '  a{color:#111;text-decoration:underline}',
  '  a[href^="http"]::after{content:" (" attr(href) ")";font-size:9pt}',
  '  pre{background:#f5f5f5;border-color:#bbb;white-space:pre-wrap}',
  '  code{background:#f5f5f5;border-color:#bbb}',
  '  .no-print{display:none!important}',
  '  .badge{border-color:#777;background:#fff;color:#111}',
  '  .callout{background:#fff;border-left:3px solid #555}',
  '}'
].join('\n');

function codeBlock(text: string): string {
  return '<pre><code>' + esc(text) + '</code></pre>';
}

/** Documentation complete admins et partenaires, autonome, partageable et imprimable en PDF. */
export function renderBlacklistDocHtml(options: BlacklistDocRenderOptions = {}): string {
  const print = options.print === true;
  const title = 'Blacklist n0mit API - Documentation administrateurs et partenaires';
  const sampleBody = '{"targetId":"123456789012345678","reason":"Raids repetes avec comptes jetables","evidence":[{"url":"https://cdn.example.org/preuve.png","mime":"image/png","sizeBytes":245760,"fileName":"preuve.png"}],"source":"partner-api"}';
  const canonical = ['POST', '/api/external/blacklist/reports', '<horodatage>', '<nonce>', '<sha256_hex_du_corps>'].join('\n');
  const sections: string[] = [];

  sections.push('<header class="doc-head"><h1>' + esc(title) + '</h1>'
    + '<p class="meta">Version documentaire ' + esc(BLACKLIST_DOC_VERSION) + ' · Mise a jour ' + esc(BLACKLIST_DOC_UPDATED_AT) + ' · Extension <code>' + esc(BLACKLIST_EXTENSION_ID) + '</code></p>'
    + '<div class="badges"><span class="badge">Administrateurs de serveur</span><span class="badge">Partenaires API</span><span class="badge">Partageable</span><span class="badge">Sans secret</span></div>'
    + '<p>Cette documentation couvre l extension <strong>Blacklist n0mit API</strong> : onboarding, regles de signalement avec preuves images, securite HMAC et nonce, validation reservee au panneau administrateur et traitement RGPD.</p>'
    + '<ul class="toc"><li><a href="#apercu">Apercu</a></li><li><a href="#roles">Roles</a></li><li><a href="#onboarding">Onboarding et desactivation</a></li><li><a href="#signalement">Regles de signalement</a></li><li><a href="#securite">Securite HMAC</a></li><li><a href="#validation">Validation admin</a></li><li><a href="#rgpd">RGPD</a></li><li><a href="#partenaires">Checklist partenaire</a></li></ul>'
    + '<div class="actions no-print"><button type="button" class="btn" onclick="window.print()">Imprimer / Enregistrer en PDF</button>'
    + '<a class="btn secondary" href="' + esc(BLACKLIST_DOC_PRINT_PATH) + '" target="_blank" rel="noopener">Version PDF automatique</a>'
    + '<span class="meta">Lien partageable : <code>' + esc(BLACKLIST_DOC_PATH) + '</code></span></div></header>');

  sections.push('<section class="card" id="apercu"><h2>1. Apercu et perimetre</h2>'
    + '<p>L extension expose un canal unique de signalement partenaire et un cadre d administration. Elle est proposee et <strong>fortement recommandee a l arrivee du bot sur un serveur</strong>, activee par defaut dans le catalogue des extensions, sans consommer le quota Free.</p>'
    + '<div class="callout ok"><strong>Principe cle :</strong> l API externe ne peut que <strong>soumettre un signalement au statut PENDING</strong>. Aucun partenaire ne peut ajouter, approuver, revoquer ou modifier directement une entree blacklist.</div>'
    + '<p>La protection effective d un serveur reste un <strong>opt-in administrateur explicite</strong> (module <code>botId:blacklist</code>, socle V2-86 avec <code>enabledByDefault: false</code>). L extension activee par defaut rend l outil visible et recommandable, mais ne declenche jamais de sanction sans opt-in et sans entree active validee.</p>'
    + '<p>La documentation est accessible depuis le panneau a l adresse <code>' + esc(BLACKLIST_DOC_PATH) + '</code>. Elle est publiquement partageable car elle ne contient aucune cle, aucun secret, aucun identifiant interne sensible ni donnee personnelle reelle.</p></section>');

  sections.push('<section class="card" id="roles"><h2>2. Qui peut faire quoi</h2>'
    + '<table><thead><tr><th>Acteur</th><th>Action autorisee</th><th>Acces</th></tr></thead><tbody>'
    + '<tr><td>Partenaire API</td><td>Soumettre un signalement PENDING avec motif et preuves images.</td><td><code>POST /api/external/blacklist/reports</code> uniquement, cle partenaire + signature HMAC.</td></tr>'
    + '<tr><td>Administrateur de serveur</td><td>Lire l etat, approuver ou rejeter un signalement, ajouter ou revoquer une entree, gerer la whitelist et l opt-in.</td><td>Panneau admin authentifie et protege CSRF : <code>/api/blacklist/*</code>.</td></tr>'
    + '<tr><td>Bot</td><td>Appliquer les entrees actives sur les arrivees de membres, avec cache borne et repli silencieux.</td><td>Interne, jamais expose par l API externe.</td></tr>'
    + '<tr><td>Proprietaire ou manager du serveur</td><td>Activer ou desactiver l extension cote manager : <code>/extensions</code> ou panneau admin.</td><td>Permission Gerer le serveur ou proprietaire.</td></tr>'
    + '</tbody></table>'
    + '<p><strong>Interdiction absolue :</strong> aucun ajout direct par API. Des champs comme <code>status</code>, <code>decision</code>, <code>approved</code>, <code>revoked</code>, <code>ttlDays</code>, <code>expiresAt</code>, <code>whitelist</code> ou <code>entryId</code> sont refuses avec HTTP <code>403</code> et le code <code>direct_management_forbidden</code>.</p></section>');

  sections.push('<section class="card" id="onboarding"><h2>3. Onboarding et desactivation explicite</h2>'
    + '<p>A l arrivee sur un serveur, le message d accueil recommande <strong>Blacklist n0mit API</strong> et indique la documentation. L extension figure dans le catalogue manager comme installee par defaut, gratuite et hors quota.</p>'
    + '<h3>Desactivation explicite</h3><ul>'
    + '<li>Dans Discord : commande <code>/extensions</code>, puis bouton <strong>Couper Blacklist</strong>.</li>'
    + '<li>Dans le panneau admin : section Extensions par serveur, bouton <strong>Desactiver</strong> sur l extension <code>blacklist-n0mit-api</code>.</li>'
    + '<li>La desactivation est persistee par serveur et n affecte pas les autres extensions ni le fonctionnement normal du bot.</li></ul>'
    + '<h3>Repli si l API est absente</h3><p>Si les variables API ne sont pas configurees, l extension reste sans erreur et le bot fonctionne normalement. Le mode est <strong>repli normal</strong> : aucune promesse de protection, aucune fuite d erreur technique, reponse neutre et journalisation bornee. Les routes externes repondent alors <code>503</code> sans detail sensible.</p>'
    + '<div class="callout">Les cles API ne se saisissent jamais dans Discord, dans le panneau ou dans la documentation. Elles sont stockees uniquement dans les variables d environnement secretes de l hebergeur.</div></section>');

  sections.push('<section class="card" id="signalement"><h2>4. Regles de signalement avec preuves images</h2>'
    + '<p>Endpoint unique : <code>POST /api/external/blacklist/reports</code>. Toute autre route <code>/api/external/*</code> repond <code>404</code>. Le corps JSON est limite a <strong>32 Ko</strong> ; un depassement renvoie <code>413</code>.</p>'
    + '<h3>Champs autorises</h3><table><thead><tr><th>Champ</th><th>Regle</th></tr></thead><tbody>'
    + '<tr><td><code>targetId</code></td><td>Identifiant Discord cible : 15 a 25 chiffres. Il est masque dans les reponses et les journaux (<code>****1234</code>).</td></tr>'
    + '<tr><td><code>reason</code></td><td>Motif clair et factuel, 3 a 500 caracteres apres normalisation des espaces. Pas de donnees personnelles inutiles.</td></tr>'
    + '<tr><td><code>evidence</code></td><td>Tableau obligatoire, au moins 1 preuve image, 5 fichiers maximum.</td></tr>'
    + '<tr><td><code>source</code></td><td>Optionnel : identifiant partenaire lisible, 2 a 40 caracteres <code>[a-z0-9._-]</code>. Par defaut <code>external-api</code>.</td></tr>'
    + '</tbody></table>'
    + '<p>Tout autre champ est refuse : HTTP <code>400</code>, code <code>unknown_field</code>.</p>'
    + '<h3>Preuves images obligatoires</h3><ul>'
    + '<li>Types MIME acceptes : <code>image/png</code>, <code>image/jpeg</code>, <code>image/webp</code>. Tout autre format, y compris SVG, est refuse.</li>'
    + '<li>Taille : de 1 octet a <strong>5 Mo par fichier</strong>, et <strong>15 Mo maximum au total</strong>.</li>'
    + '<li>URL HTTPS publique obligatoire, <strong>2048 caracteres maximum</strong>, sans identifiants dans l URL, sans localhost, sans adresse IP, sans domaine <code>.local</code> ou <code>.internal</code>.</li>'
    + '<li><code>fileName</code> optionnel : les separateurs de chemin sont retires et le nom est borne a 120 caracteres.</li>'
    + '<li>Les preuves doivent etre pertinentes, lisibles et strictement necessaires a la verification du signalement.</li></ul>'
    + '<h3>Exemple de corps valide</h3>' + codeBlock(sampleBody)
    + '<p>Un signalement valide cree toujours un enregistrement <strong>PENDING</strong> avec un identifiant de trace. La reponse est <code>201</code> et ne contient jamais de secret ni d identifiant complet non masque.</p></section>');

  sections.push('<section class="card" id="securite"><h2>5. Securite : cle dediee, HMAC-SHA256 et nonce anti-replay</h2>'
    + '<p>Chaque requete partenaire doit porter quatre en-tetes :</p>'
    + '<table><thead><tr><th>En-tete</th><th>Contenu attendu</th></tr></thead><tbody>'
    + '<tr><td><code>x-blacklist-key</code></td><td>Cle partenaire dediee. Comparaison en temps constant. Aucune reutilisation d une cle de bot ou de panneau.</td></tr>'
    + '<tr><td><code>x-blacklist-timestamp</code></td><td>Horodatage Unix en secondes (10 chiffres) ou millisecondes (13 chiffres), tolere a plus ou moins <strong>5 minutes</strong>.</td></tr>'
    + '<tr><td><code>x-blacklist-nonce</code></td><td>Valeur unique de 16 a 96 caracteres <code>[A-Za-z0-9_-]</code>, a usage unique, memorisee <strong>10 minutes</strong>.</td></tr>'
    + '<tr><td><code>x-blacklist-signature</code></td><td>HMAC-SHA256 hexadecimal (64 caracteres) de la chaine canonique ci-dessous, calcule avec le secret HMAC partenaire.</td></tr>'
    + '</tbody></table>'
    + '<h3>Chaine canonique a signer</h3>' + codeBlock(canonical)
    + '<p>La methode est en majuscules, le chemin est exactement <code>/api/external/blacklist/reports</code>, l horodatage et le nonce sont ceux des en-tetes, et la derniere ligne est le SHA-256 hexadecimal du corps brut envoye tel quel. La signature est ensuite calculee par HMAC-SHA256 avec le secret partage, puis encodee en hexadecimal minuscule.</p>'
    + '<h3>Reponses de securite</h3><table><thead><tr><th>Code</th><th>Cas</th></tr></thead><tbody>'
    + '<tr><td><code>401</code></td><td>Cle invalide, horodatage invalide ou expire, nonce mal forme ou signature invalide. Message generique, sans indice exploitable.</td></tr>'
    + '<tr><td><code>403</code></td><td>Tentative de gestion directe : champ de decision interdit (<code>direct_management_forbidden</code>).</td></tr>'
    + '<tr><td><code>409</code></td><td>Replay detecte : nonce deja utilise (<code>replay detecte : nonce deja utilise</code>).</td></tr>'
    + '<tr><td><code>413</code></td><td>Corps superieur a 32 Ko.</td></tr>'
    + '<tr><td><code>429</code></td><td>Rate-limit depasse : 30 requetes par minute et par IP, avec <code>Retry-After</code>.</td></tr>'
    + '<tr><td><code>503</code></td><td>API absente ou non configuree, ou stockage indisponible. Mode repli normal, aucun secret dans la reponse.</td></tr>'
    + '</tbody></table>'
    + '<p>Le secret HMAC et la cle partenaire ne sont jamais inclus dans les reponses, les journaux, <code>/health</code>, la documentation ou le panneau. Seul un etat borne est publie : configure oui ou non, cle masquee et indicateur HMAC configure.</p></section>');

  sections.push('<section class="card" id="validation"><h2>6. Validation par le panneau administrateur uniquement</h2>'
    + '<p>Toute decision passe par une session admin authentifiee et un jeton CSRF. Les routes externes ne donnent jamais acces a ces operations.</p>'
    + '<table><thead><tr><th>Operation admin</th><th>Route</th><th>Effet</th></tr></thead><tbody>'
    + '<tr><td>Lire l etat</td><td><code>GET /api/blacklist/state</code></td><td>Liste des signalements, entrees et whitelist, avec cibles masquees.</td></tr>'
    + '<tr><td>Decider</td><td><code>POST /api/blacklist/reports/:id/decision</code></td><td>APPROVE ou REJECT. Une approbation cree une entree ACTIVE ; une rejection laisse le signalement REJECTED.</td></tr>'
    + '<tr><td>Ajouter directement</td><td><code>POST /api/blacklist/entries</code></td><td>Reserve a l admin. TTL par defaut 30 jours, maximum 180 jours.</td></tr>'
    + '<tr><td>Revoquer une entree</td><td><code>POST /api/blacklist/entries/:id/revoke</code></td><td>Passe l entree a REVOKED avec motif et trace.</td></tr>'
    + '<tr><td>Gerer la whitelist</td><td><code>POST /api/blacklist/whitelist</code> et <code>/whitelist/:id/revoke</code></td><td>Exemption active bloquant tout ajout en blacklist, avec exemption staff possible.</td></tr>'
    + '<tr><td>Opt-in serveur</td><td><code>POST /api/blacklist/opt-in</code></td><td>Active ou coupe la protection du serveur, avec dry-run disponible.</td></tr>'
    + '</tbody></table>'
    + '<p>Le statut initial est toujours <strong>PENDING</strong>. Toute decision journalise l auteur, la date et le motif. Le dry-run permet de verifier l impact sans mutation. Une whitelist active est prioritaire et bloque l ajout. Le bot applique avec un cache borne, un TTL de 60 secondes et un repli silencieux si la lecture est impossible.</p></section>');

  sections.push('<section class="card" id="rgpd"><h2>7. RGPD et minimisation des donnees</h2>'
    + '<p>La blacklist traite uniquement les donnees necessaires a la lutte contre les raids et abus : identifiant Discord cible, motif, URL et metadonnees des preuves images, source, statut, dates et auteur de decision. Aucune donnee de profil Discord, aucun contenu de message et aucune donnee sensible ne sont demandes.</p>'
    + '<ul>'
    + '<li><strong>Finalite :</strong> securite des serveurs et prevention des abus (interet legitime), avec validation humaine par un administrateur.</li>'
    + '<li><strong>Conservation :</strong> entrees par defaut 30 jours, maximum 180 jours, sauf revocation ou whitelist anterieure. Les signalements rejetes restent traces pour l audit borne.</li>'
    + '<li><strong>Minimisation :</strong> identifiants masques dans les reponses et journaux, preuves limitees a 5 fichiers et 15 Mo au total, pas de copie dans les logs.</li>'
    + '<li><strong>Droits :</strong> acces, rectification, effacement et export via les routes protegees du panneau ou la procedure RGPD du bot. Un administrateur peut revoquer une entree ou une whitelist a tout moment.</li>'
    + '<li><strong>Securite :</strong> TLS, cle et secret HMAC stockes uniquement cote hebergeur, comparaisons en temps constant, nonce anti-replay, rate-limit, journaux rediges sans secret.</li></ul>'
    + '<p>Les partenaires doivent signaler uniquement des faits verifiables et conserver leur propre base de preuve conformement a leurs obligations.</p></section>');

  sections.push('<section class="card" id="partenaires"><h2>8. Checklist partenaire avant envoi</h2><ol>'
    + '<li>Verifier que la cible est un identifiant Discord valide et que le motif est factuel, sans donnee inutile.</li>'
    + '<li>Joindre au moins une preuve image PNG, JPEG ou WebP, publique en HTTPS, dans les limites 5 Mo par fichier et 15 Mo au total.</li>'
    + '<li>Construire le corps JSON uniquement avec <code>targetId</code>, <code>reason</code>, <code>evidence</code> et eventuellement <code>source</code>.</li>'
    + '<li>Calculer le SHA-256 du corps brut, former la chaine canonique, signer en HMAC-SHA256 et generer un nonce unique.</li>'
    + '<li>Envoyer les quatre en-tetes de securite et verifier le code de reponse : <code>201</code> attendu, <code>409</code> signifie nonce a regenerer.</li>'
    + '<li>Ne jamais integrer de cle ou de secret dans un message, un ticket, un ecran ou un depot. En cas de fuite suspectee, demander une rotation a l editeur.</li></ol>'
    + '<div class="callout ok"><strong>Rappel :</strong> un signalement n est jamais une sanction automatique. Seul un administrateur peut valider, ajouter, revoquer ou exempter.</div>'
    + '<div class="actions no-print"><button type="button" class="btn" onclick="window.print()">Imprimer / Enregistrer en PDF</button>'
    + '<a class="btn secondary" href="' + esc(BLACKLIST_DOC_PATH) + '">Lien de partage</a></div></section>');

  sections.push('<p class="foot">Blacklist n0mit API · documentation autonome sans secret · version ' + esc(BLACKLIST_DOC_VERSION) + ' · ' + esc(BLACKLIST_DOC_UPDATED_AT) + ' · compatible avec les compteurs slash 435 / 223 / 23 et 25 migrations inchangees.</p>');

  const autoPrint = print ? '<script>window.addEventListener("load",function(){window.print();});</script>' : '';
  return '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    + '<meta name="description" content="Documentation Blacklist n0mit API : signalement avec preuves images, securite HMAC et nonce, validation admin, RGPD.">'
    + '<title>' + esc(title) + '</title><style>' + DOC_STYLE + '</style></head><body><main>'
    + sections.join('\n') + '</main>' + autoPrint + '</body></html>';
}
