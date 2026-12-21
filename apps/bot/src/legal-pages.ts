import { RETENTION_LABELS, RETENTION_POLICY_DAYS, type RetentionKey } from './data-retention';

export type LegalPageKind = 'privacy' | 'terms';
export interface LegalPage { kind: LegalPageKind; path: string; title: string; html: string }

export const LEGAL_PAGE_PATHS: Record<LegalPageKind, string> = {
  privacy: '/confidentialite',
  terms: '/conditions',
};

const STYLE = '<style>body{margin:0;background:#0e131c;color:#e6ebf5;font:15px/1.65 -apple-system,Segoe UI,Roboto,sans-serif}main{max-width:900px;margin:0 auto;padding:36px 22px 70px}h1{font-size:26px;margin:0 0 8px}h2{font-size:18px;margin:28px 0 8px}p,li{color:#cbd5e1}a{color:#7da2ff}nav{margin:18px 0}.card{background:#121722;border:1px solid #222b3d;border-radius:14px;padding:18px;margin:16px 0}table{width:100%;border-collapse:collapse}td,th{border-bottom:1px solid #222b3d;padding:8px 6px;text-align:left}</style>';

function page(title: string, body: string): string {
  return '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    + '<title>' + title + '</title>' + STYLE + '</head><body><main>'
    + '<nav><a href="/">Panneau</a> · <a href="/confidentialite">Confidentialité</a> · <a href="/conditions">Conditions</a></nav>'
    + '<h1>' + title + '</h1>' + body + '</main></body></html>';
}

export function privacyHtml(): string {
  const rows = (Object.keys(RETENTION_POLICY_DAYS) as RetentionKey[])
    .map((key) => '<tr><td>' + RETENTION_LABELS[key] + '</td><td>' + RETENTION_POLICY_DAYS[key] + ' jours</td></tr>')
    .join('');
  return page('Politique de confidentialité',
    '<p>Dernière mise à jour : 21 décembre 2026. Cette politique décrit les données traitées par n0mit GestionBot -Ext pour fournir ses fonctions de gestion de serveur Discord.</p>'
    + '<div class="card"><h2>Données collectées</h2><ul>'
    + '<li>Identifiants Discord du serveur, du membre, des rôles et des salons nécessaires au fonctionnement.</li>'
    + '<li>Réglages du serveur et du bot (préfixe, langue, modules, automatisations).</li>'
    + '<li>Données de modération, sanctions, notes, tickets, suggestions, niveaux, XP, économie et participations aux tirages ou sondages.</li>'
    + '<li>Contenu des messages uniquement lorsqu il déclenche une commande à préfixe ou une règle d automod sur un serveur où le bot est installé.</li>'
    + '<li>Journaux techniques bornés et anonymisés pour la sécurité et le diagnostic.</li></ul></div>'
    + '<div class="card"><h2>Finalités et bases légales</h2><p>Les données servent à exécuter le service demandé par l administrateur du serveur (exécution du contrat), à assurer la sécurité et prévenir les abus (intérêt légitime), et à respecter les obligations légales applicables. Aucune donnée n est revendue ni utilisée pour la publicité.</p></div>'
    + '<div class="card"><h2>Durées de conservation</h2><table><thead><tr><th>Catégorie</th><th>Durée par défaut</th></tr></thead><tbody>'
    + rows + '</tbody></table><p>Un balayage planifié applique ces durées. Les données d un serveur sont purgées lorsqu il retire le bot ou supprime le serveur.</p></div>'
    + '<div class="card"><h2>Vos droits</h2><p>Vous pouvez demander l accès, l export, la rectification ou la suppression de vos données. L administrateur du bot peut exporter les données d un membre ou les supprimer depuis les routes protégées du panneau. Les références résiduelles dans les contenus partagés sont alors supprimées ou anonymisées. Vous pouvez aussi vous adresser à l autorité de contrôle compétente.</p></div>'
    + '<div class="card"><h2>Sécurité et contacts</h2><p>Les jetons sont chiffrés au repos et les journaux masquent les secrets. Pour exercer vos droits, contactez l administrateur du serveur ou l éditeur du bot via le panneau.</p></div>');
}

export function termsHtml(): string {
  return page('Conditions d utilisation',
    '<p>Dernière mise à jour : 21 décembre 2026. En invitant ou en utilisant n0mit GestionBot -Ext, vous acceptez les présentes conditions.</p>'
    + '<div class="card"><h2>Service</h2><p>Le bot fournit des outils de gestion, modération, accueil, tickets, niveaux, économie, tirages et sondages sur Discord. Le service est fourni en l état, sans garantie de disponibilité continue, notamment sur une offre gratuite ou en cas de maintenance.</p></div>'
    + '<div class="card"><h2>Utilisation acceptable</h2><p>Vous devez respecter les conditions de Discord, les lois applicables et les droits des membres. Il est interdit d utiliser le bot pour du harcèlement, du spam, de la surveillance abusive, la collecte illicite de données ou toute activité malveillante.</p></div>'
    + '<div class="card"><h2>Responsabilité de l administrateur</h2><p>L administrateur du serveur choisit les modules activés, les sanctions et les données conservées. Il lui appartient d informer ses membres et d exercer les demandes d accès ou de suppression conformément à la politique de confidentialité.</p></div>'
    + '<div class="card"><h2>Données et résiliation</h2><p>Les données sont traitées selon la politique de confidentialité. Vous pouvez retirer le bot à tout moment ; les données du serveur sont alors purgées. Les fonctionnalités peuvent évoluer ou être interrompues pour raison de sécurité ou de maintenance.</p></div>'
    + '<div class="card"><h2>Droit applicable</h2><p>Sauf règle impérative contraire, le droit français s applique. Les litiges seront d abord traités à l amiable avec l éditeur du bot.</p></div>');
}

export function legalPageForPath(pathname: string): LegalPage | null {
  if (pathname === '/confidentialite' || pathname === '/privacy') {
    return { kind: 'privacy', path: LEGAL_PAGE_PATHS.privacy, title: 'Politique de confidentialité', html: privacyHtml() };
  }
  if (pathname === '/conditions' || pathname === '/terms') {
    return { kind: 'terms', path: LEGAL_PAGE_PATHS.terms, title: 'Conditions d utilisation', html: termsHtml() };
  }
  return null;
}
