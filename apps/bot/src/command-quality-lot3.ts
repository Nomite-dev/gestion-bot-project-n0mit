/**
 * V2-85 - qualite reelle du troisieme lot de commandes historiques.
 * Helpers purs, bornes et testables : couleur de role, tirages, boutique,
 * accueil, licence, responsable, configuration et repli partenariats.
 */
import type { EmbedSpec } from './commands';
import { clipActionText, successEmbed } from './action-feedback';
import { maskLicenceKey } from './licence-admin';

export const SHOP_MAX_ITEMS = 50;
export const GIVEAWAY_MIN_MS = 30000;
export const GIVEAWAY_MAX_MS = 30 * 86400000;
export const WELCOME_DEFAULT_TEMPLATE = 'Bienvenue {membre} sur {serveur} !';

export type RoleColorParse =
  | { ok: true; color: string }
  | { ok: false; description: string };

/** Valide une couleur hexadecimale #rgb ou #rrggbb et la normalise en minuscules. */
export function parseRoleColor(raw: unknown): RoleColorParse {
  const value = typeof raw === 'string' ? raw.trim() : raw === null || raw === undefined ? '' : String(raw).trim();
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value);
  if (!match) return { ok: false, description: 'Couleur invalide : utilise un code hexadecimal comme #2f62f0.' };
  let hex = match[1]!.toLowerCase();
  if (hex.length === 3) hex = hex.split('').map((char) => char + char).join('');
  return { ok: true, color: '#' + hex };
}

export type GiveawayDurationParse =
  | { ok: true; ms: number; label: string }
  | { ok: false; description: string };

export function formatDurationLabel(ms: number): string {
  if (ms % 86400000 === 0) return (ms / 86400000) + ' jour(s)';
  if (ms % 3600000 === 0) return (ms / 3600000) + ' heure(s)';
  if (ms % 60000 === 0) return (ms / 60000) + ' minute(s)';
  return Math.round(ms / 1000) + ' seconde(s)';
}

/** Valide une duree de tirage entre 30 secondes et 30 jours ; vide = 10 minutes. */
export function parseGiveawayDuration(raw: unknown): GiveawayDurationParse {
  const value = typeof raw === 'string' ? raw.trim() : raw === null || raw === undefined ? '' : String(raw).trim();
  const effective = value || '10m';
  const match = /^(\d+(?:[.,]\d+)?)\s*([smhjd])$/i.exec(effective);
  if (!match) return { ok: false, description: 'Duree invalide : utilise par exemple 10m, 2h ou 3j.' };
  const amount = Number(match[1]!.replace(',', '.'));
  const unit = match[2]!.toLowerCase();
  const multipliers: Record<string, number> = { s: 1000, m: 60000, h: 3600000, j: 86400000, d: 86400000 };
  const ms = Math.round(amount * (multipliers[unit] ?? 0));
  if (!Number.isFinite(ms) || ms < GIVEAWAY_MIN_MS || ms > GIVEAWAY_MAX_MS) {
    return { ok: false, description: 'Duree hors limites : entre 30 secondes et 30 jours.' };
  }
  return { ok: true, ms, label: formatDurationLabel(ms) };
}

export function normalizeGiveawayWinners(raw: unknown): number {
  const value = Number(raw);
  if (!Number.isFinite(value)) return 1;
  return Math.min(20, Math.max(1, Math.trunc(value)));
}

/** Embed de lancement d'un tirage, titre et texte bornes. */
export function buildGiveawayEmbed(prize: unknown, endsAt: Date, winners: unknown): EmbedSpec {
  const safePrize = clipActionText(prize || 'Un prix', 180) || 'Un prix';
  const count = normalizeGiveawayWinners(winners);
  const dateLabel = endsAt instanceof Date && !Number.isNaN(endsAt.getTime())
    ? endsAt.toISOString().replace('T', ' ').slice(0, 16) + ' UTC'
    : 'date inconnue';
  return {
    ...successEmbed('Tirage au sort : ' + safePrize, 'Clique sur 🎉 pour participer.\nFin : ' + dateLabel, [
      { name: 'Prix', value: safePrize, inline: true },
      { name: 'Gagnants', value: String(count), inline: true },
    ]),
    footer: 'n0mit GestionBot -Ext · tirages',
  };
}

export type ShopItemParse =
  | { ok: true; name: string; price: number }
  | { ok: false; description: string };

/** Valide un article de boutique au format Nom | Prix. */
export function parseShopItemInput(raw: unknown): ShopItemParse {
  const value = typeof raw === 'string' ? raw : raw === null || raw === undefined ? '' : String(raw);
  const parts = value.split('|').map((part) => part.trim().replace(/\s+/g, ' '));
  if (parts.length < 2 || !parts[0]) {
    return { ok: false, description: 'Nom puis prix, separes par une barre : boutique-ajouter Carte cadeau | 500' };
  }
  const name = clipActionText(parts[0], 80);
  const price = Math.floor(Number((parts[1] ?? '').replace(',', '.')));
  if (!name) return { ok: false, description: 'Le nom de l article est vide.' };
  if (!Number.isFinite(price) || price < 1) {
    return { ok: false, description: 'Le prix doit etre un nombre de pieces superieur a zero.' };
  }
  return { ok: true, name, price };
}

export function buildShopAddedEmbed(name: unknown, price: number, total: number): EmbedSpec {
  const safeName = clipActionText(name, 80) || 'Article';
  const safeTotal = Number.isFinite(total) && total >= 0 ? Math.trunc(total) : 1;
  return {
    ...successEmbed('Article ajoute', '**' + safeName + '** a ' + price + ' pieces.', [
      { name: 'Nom', value: safeName, inline: true },
      { name: 'Prix', value: price + ' pieces', inline: true },
      { name: 'Articles', value: String(safeTotal), inline: true },
    ]),
    footer: 'n0mit GestionBot -Ext · boutique',
  };
}

/** Rend un message d'accueil avec variables {membre}, {serveur} et {membres}. */
export function renderWelcomeMessage(template: unknown, memberLabel: string, guildName: string, memberCount?: number): string {
  const raw = typeof template === 'string' && template.trim() ? template.trim() : WELCOME_DEFAULT_TEMPLATE;
  const count = typeof memberCount === 'number' && Number.isFinite(memberCount) ? String(Math.max(0, Math.trunc(memberCount))) : '';
  const rendered = raw
    .replace(/\{membre\}/g, clipActionText(memberLabel || 'membre test', 100))
    .replace(/\{serveur\}/g, clipActionText(guildName || 'ce serveur', 100))
    .replace(/\{membres\}/g, count);
  return clipActionText(rendered, 1800);
}

export function buildWelcomeTestEmbed(channelId: unknown, content: unknown): EmbedSpec {
  const id = clipActionText(channelId, 32) || 'inconnu';
  return {
    ...successEmbed('Message de test envoye', 'Message envoye dans <#' + id + '>.', [
      { name: 'Salon', value: '<#' + id + '>', inline: true },
      { name: 'Contenu', value: clipActionText(content, 900), inline: false },
    ]),
    footer: 'n0mit GestionBot -Ext · accueil',
  };
}

function maskedLicence(value: unknown): string {
  return maskLicenceKey(typeof value === 'string' ? value : value === null || value === undefined ? '' : String(value));
}

export function buildLicenceInfoEmbed(licence: unknown, plan: unknown): EmbedSpec {
  const masked = clipActionText(maskedLicence(licence) || 'inconnue', 80);
  const safePlan = clipActionText(plan || 'gratuit', 40) || 'gratuit';
  return {
    ...successEmbed('Licence du bot', 'Licence et plan du bot, cle toujours masquee.', [
      { name: 'Cle masquee', value: masked, inline: false },
      { name: 'Plan', value: safePlan, inline: true },
    ]),
    footer: 'La cle complete reste dans l onglet Licences du panneau.',
  };
}

export function buildLicenceCommandEmbed(licence: unknown, plan: unknown, prefix = '!'): EmbedSpec {
  const masked = clipActionText(maskedLicence(licence) || 'inconnue', 80);
  const safePlan = clipActionText(plan || 'gratuit', 40) || 'gratuit';
  const p = clipActionText(prefix || '!', 10) || '!';
  return {
    ...successEmbed('Licence', 'Licence et plan du bot, cle toujours masquee.', [
      { name: 'Cle masquee', value: '`' + masked + '`', inline: false },
      { name: 'Plan', value: safePlan, inline: true },
      { name: 'Cle complete', value: 'Tape ' + p + 'licence prive (ou /licence avec mode prive) : elle est envoyee en message prive si tu es proprietaire du bot ou du serveur.', inline: false },
      { name: 'Gerer le plan', value: 'Depuis le tableau de bord, onglet Licences : mensuel, prolongation ou a vie.', inline: false },
    ]),
    footer: 'n0mit GestionBot -Ext',
  };
}

export interface ResponsibleInfo {
  guildOwnerId: string;
  guildOwnerTag?: string | null;
  botOwnerId?: string | null;
  botOwnerTag?: string | null;
  memberId?: string | null;
  prefix?: string;
  botName?: string;
  ownerLookupFailed?: boolean;
}

function mentionFor(id: unknown, tag?: unknown): string | null {
  const safeId = clipActionText(id, 32);
  if (!safeId) return null;
  const safeTag = typeof tag === 'string' && tag.trim() ? ' (' + clipActionText(tag, 80) + ')' : '';
  return '<@' + safeId + '>' + safeTag;
}

export function buildResponsibleEmbed(input: ResponsibleInfo): EmbedSpec {
  const serverOwner = mentionFor(input.guildOwnerId) ?? '<@inconnu>';
  const botOwner = mentionFor(input.botOwnerId, input.botOwnerTag);
  const nomServeur = serverOwner + (input.ownerLookupFailed ? ' (nom non recupere)' : '');
  const toiBot = Boolean(input.botOwnerId && input.memberId && String(input.memberId) === String(input.botOwnerId));
  const toiServeur = Boolean(input.memberId && String(input.memberId) === String(input.guildOwnerId));
  const p = clipActionText(input.prefix || '!', 10) || '!';
  const fields: Array<{ name: string; value: string; inline?: boolean }> = [
    {
      name: 'Proprietaire du bot',
      value: botOwner
        ? botOwner + (toiBot ? ' : c est toi.' : ' : il gere ce bot sur tous ses serveurs et peut attribuer le proprietaire depuis le panneau.')
        : 'Aucun proprietaire attribue pour l instant. Il se regle dans le panneau, fiche du bot, bouton Attribuer : colle l identifiant Discord de la personne.',
      inline: false,
    },
    { name: 'Proprietaire du serveur', value: nomServeur + (toiServeur ? ' : c est toi.' : ''), inline: false },
    {
      name: 'Qui peut configurer ici',
      value: toiBot || toiServeur
        ? 'Toi : ' + p + 'config ou /config.'
        : 'Le proprietaire du bot et le proprietaire du serveur. Les autres membres doivent avoir les permissions Discord correspondantes.',
      inline: false,
    },
  ];
  if (input.botOwnerId && String(input.botOwnerId) !== String(input.guildOwnerId)) {
    fields.push({
      name: 'Pourquoi deux personnes',
      value: 'Le proprietaire du bot le gere partout, sur tous les serveurs. Celui du serveur garde la main sur son propre serveur et sur les commandes qui exigent une permission Discord.',
      inline: false,
    });
  }
  return {
    ...successEmbed('Responsable de la configuration', botOwner || nomServeur, fields),
    footer: clipActionText(input.botName || 'n0mit GestionBot -Ext', 120),
  };
}

export function buildConfigNoticeEmbed(prefix = '!'): EmbedSpec {
  const p = clipActionText(prefix || '!', 10) || '!';
  return {
    ...successEmbed('Configuration', 'Utilise le menu interactif : /config ou ' + p + 'config.', [
      { name: 'Acces', value: '/config ou ' + p + 'config', inline: true },
      { name: 'Droits', value: 'Gerer le serveur requis.', inline: true },
      { name: 'Reglages', value: 'Accueil, journal, modules, prefixe et tickets.', inline: false },
    ]),
    footer: 'n0mit GestionBot -Ext · configuration',
  };
}

export function buildPartnersUnavailableEmbed(): EmbedSpec {
  return {
    title: 'Partenariats indisponibles',
    description: 'Le panneau Partenariats n a pas pu etre ouvert. Reessaie dans un instant.',
    footer: 'n0mit GestionBot -Ext · partenariats',
  };
}

/** Borne tout EmbedSpec a 100/900 caracteres et 8 champs maximum. */
export function boundEmbedSpec(spec: EmbedSpec): EmbedSpec {
  const out: EmbedSpec = { ...spec, title: clipActionText(spec.title, 100) || 'Information' };
  if (typeof spec.description === 'string') out.description = clipActionText(spec.description, 900);
  if (spec.fields?.length) {
    out.fields = spec.fields.slice(0, 8).map((field) => ({
      name: clipActionText(field.name, 120) || 'Detail',
      value: clipActionText(field.value, 900) || '-',
      inline: field.inline === true,
    }));
  }
  if (typeof spec.footer === 'string') out.footer = clipActionText(spec.footer, 120);
  return out;
}
