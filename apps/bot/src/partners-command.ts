import { ActionRowBuilder, ButtonBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } from 'discord.js';
import { neutralizeMassMentions } from '../../../packages/victor-hugo-partners/src/index';
import { buttonRow, channelSelectRow, createPanelCard, panelPayload, selectRow, type PanelButtonInput, type PanelPayload } from './panel-kit';
import { normalizePartnerChannelSettings, type PartnerChannelSettings } from './partners-channels';
import { routePrefixMessage } from './prefix-router';
import { isValidPartnerInviteUrl, type PartnerInviteProvider } from './partners-invite';
import { BoundedCache } from './cache-policy';

export const NEUTRAL_PARTNER_PREVIEW =
  'Bonjour, nous représentons un serveur communautaire et proposons un partenariat simple : échange d’annonces et de salons, respect mutuel, retrait possible à tout moment.';

export interface PartnerProfileLike {
  code?: string | null;
  guild_id?: string;
  name?: string;
  members?: number;
  member_count?: number;
  online?: number;
  icon?: string | null;
  invite?: string | null;
  pub?: string | null;
  open?: boolean;
  min_members?: number;
  new_code?: boolean;
}

export interface PartnerLinkLike {
  id: number;
  status?: string;
  code?: string | null;
  peer?: PartnerProfileLike | null;
}

export interface PartnersRuntimeStatusLike {
  configured: boolean;
  running: boolean;
  connected: boolean;
  keyMasked: string | null;
  pendingRequests: number;
  activeLinks: number;
  requests: PartnerLinkLike[];
  links: PartnerLinkLike[];
}

/** Corps envoyé à PUT /v1/partners/servers/{guild_id} depuis le modal d'édition. */
export interface PartnerFicheUpdate {
  name: string;
  pub: string | null;
  invite: string | null;
  open: boolean;
  min_members: number;
  /** Effectif Discord : toujours renvoyé pour ne jamais écraser la fiche à 0. */
  members?: number;
  member_count?: number;
}

/** Corps minimal de création automatique sur 404 (PUT /v1/partners/servers/{guild_id}). */
export interface PartnerServerCreateInput {
  name: string;
  members?: number;
  member_count?: number;
  invite?: string | null;
  open?: boolean;
  min_members?: number;
}

export interface PartnerServerMutationLike {
  ok: boolean;
  code?: string;
  server?: PartnerProfileLike | null;
  new_code?: boolean;
}

/** Contrat minimal du runtime partenariats, facile à simuler en test. */
export interface PartnersPanelRuntime {
  readonly configured: boolean;
  lookup(code: string): Promise<{ ok: boolean; server?: PartnerProfileLike | null }>;
  getServer(guildId: string): Promise<{ ok: boolean; code?: string; server?: PartnerProfileLike | null }>;
  putServer?(guildId: string, profile: PartnerFicheUpdate | PartnerServerCreateInput): Promise<PartnerServerMutationLike>;
  propose(input: { guild_id: string; code: string; by?: string }): Promise<{ ok: boolean }>;
  listLinks(guildId: string, status?: string): Promise<{ ok: boolean; links?: PartnerLinkLike[] }>;
  accept?(id: number | string, input: { guild_id: string; by?: string }): Promise<{ ok: boolean; link?: PartnerLinkLike | null }>;
  refuse?(id: number | string, input: { guild_id: string; by?: string }): Promise<{ ok: boolean; link?: PartnerLinkLike | null }>;
  endLink?(id: number | string, input: { guild_id: string; by?: string }): Promise<{ ok: boolean; link?: PartnerLinkLike | null }>;
  status(): PartnersRuntimeStatusLike;
}

export interface PartnersPanelInput {
  guildId: string;
  guildName?: string;
  guildMemberCount?: number;
  args: string[];
  memberCanManage: boolean;
  settings?: PartnerChannelSettings | null;
  /** Fournisseur d'invitation Discord pour l'auto-init 404 ou les PUT sans invitation. */
  inviteProvider?: PartnerInviteProvider;
}

/** Conserve les paragraphes (\n\n), le Markdown, les emojis et les liens ; neutralise seulement @everyone/@here. */
export function formatPartnerPub(raw: unknown, max = 1024): string {
  const text = neutralizeMassMentions(String(raw ?? ''))
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
  return text.length > max ? text.slice(0, max) : text;
}

export type PartnersPanelPayload = PanelPayload;

export interface PartnerEditPreparationOk {
  ok: true;
  modal: ModalBuilder;
}

export interface PartnerEditPreparationError {
  ok: false;
  message: string;
}

export type PartnerEditPreparation = PartnerEditPreparationOk | PartnerEditPreparationError;

export interface PartnerFicheParseOk {
  ok: true;
  value: PartnerFicheUpdate;
}

export interface PartnerFicheParseError {
  ok: false;
  message: string;
}

export type PartnerFicheParseResult = PartnerFicheParseOk | PartnerFicheParseError;

export interface PartnerFicheUpdateResult {
  ok: boolean;
  message: string;
  code?: string;
  invite?: string | null;
  inviteGenerated?: boolean;
}

export interface PartnerResyncResult extends PartnerFicheUpdateResult {
  changed?: boolean;
}

type ApiErrorInfo = {
  status: number | null;
  retryAfterSec: number | null;
  code: string | null;
  message: string;
  details: unknown;
};

type PanelFieldLike = { name: string; value: string; inline?: boolean };

export function normalizePartnerCodeInput(raw: unknown): string | null {
  const value = String(raw ?? '').trim().toUpperCase();
  if (!/^VH-[A-Z0-9]{6}$/.test(value)) return null;
  return value;
}

/** Masque toute clé ou jeton qui aurait pu se glisser dans un message d'erreur. */
export function scrubPartnerSecrets(raw: unknown): string {
  return String(raw ?? '')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [masqué]')
    .replace(/vhp_[A-Za-z0-9._-]{4,}/g, 'vhp_••••••••');
}

function readApiError(error: unknown): ApiErrorInfo {
  let status: number | null = null;
  let retryAfterSec: number | null = null;
  let code: string | null = null;
  let details: unknown = null;
  let message = '';
  if (error && typeof error === 'object') {
    const record = error as Record<string, unknown>;
    const rawStatus = Number(record['status']);
    if (Number.isFinite(rawStatus) && rawStatus > 0) status = Math.floor(rawStatus);
    const retryValue = record['retryAfterSec'];
    if (retryValue !== null && retryValue !== undefined && retryValue !== '') {
      const rawRetry = Number(retryValue);
      if (Number.isFinite(rawRetry) && rawRetry >= 0) retryAfterSec = Math.ceil(rawRetry);
    }
    if (typeof record['message'] === 'string') message = record['message'];
    const rawCode = record['code'];
    code = typeof rawCode === 'string' && rawCode.trim() ? rawCode.trim() : null;
    details = record['details'] ?? null;
  }
  if (!message && typeof error === 'string') message = error;
  if (!message) message = 'Service indisponible.';
  return { status, retryAfterSec, code, message, details };
}

function formatRetryDelay(seconds: number): string {
  const total = Math.max(0, Math.ceil(seconds));
  if (total < 60) return total + ' s';
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return rest ? minutes + ' min ' + rest + ' s' : minutes + ' min';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Lit un effectif API ou Discord sans transformer une absence en zéro. */
function memberCountValue(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const value = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.floor(value);
}

/** Seul un effectif Discord strictement positif est renvoyé dans un PUT. */
function positiveMemberCount(raw: unknown): number | null {
  const value = memberCountValue(raw);
  return value !== null && value > 0 ? value : null;
}

function profileMemberCount(profile: PartnerProfileLike | null | undefined): number | null {
  if (!profile) return null;
  return memberCountValue(profile.members) ?? memberCountValue(profile.member_count);
}

/** Envoie les deux alias du contrat (members historique et member_count API). */
function withMemberCountFields<T extends object>(base: T, raw: unknown): T & { members?: number; member_count?: number } {
  const members = positiveMemberCount(raw);
  if (members === null) return base;
  return { ...base, members, member_count: members };
}

function membersLabel(count: number): string {
  return count + ' membre' + (count > 1 ? 's' : '');
}

interface PartnerAutoInvite {
  invite: string | null;
  generated: boolean;
  warning: string | null;
}

/** Réutilise une invitation valide, sinon tente la génération Discord et garde un repli lisible. */
async function resolvePartnerInvite(current: string | null | undefined, provider?: PartnerInviteProvider): Promise<PartnerAutoInvite> {
  const existing = typeof current === 'string' && current.trim() ? current.trim().slice(0, 200) : null;
  if (existing && isValidPartnerInviteUrl(existing)) return { invite: existing, generated: false, warning: null };
  if (typeof provider !== 'function') return { invite: existing, generated: false, warning: null };
  try {
    const result = await provider();
    if (result && result.ok && isValidPartnerInviteUrl(result.invite)) {
      return { invite: result.invite.trim().slice(0, 200), generated: true, warning: null };
    }
    const fallback = result && result.ok === false && typeof result.message === 'string' && result.message.trim()
      ? result.message.trim()
      : 'Invitation automatique impossible : réponse Discord sans lien valide. Ajoute la permission « Créer une invitation » ou renseigne une invitation dans « Modifier ma fiche ».';
    return { invite: existing, generated: false, warning: scrubPartnerSecrets(fallback).replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 260) };
  } catch (error) {
    const detail = scrubPartnerSecrets(error instanceof Error ? error.message : String(error ?? 'erreur Discord')).replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/[.…]+$/, '').slice(0, 160);
    return { invite: existing, generated: false, warning: 'Invitation automatique impossible : ' + (detail || 'erreur Discord') + '. Ajoute la permission « Créer une invitation » ou renseigne une invitation dans « Modifier ma fiche ».' };
  }
}

function partnerMutationMessage(base: string, auto: PartnerAutoInvite): string {
  const parts = [base.replace(/[.]+$/, '')];
  if (auto.generated) parts.push('invitation créée automatiquement');
  if (auto.warning) parts.push(auto.warning.replace(/[.]+$/, ''));
  return parts.join(' · ') + '.';
}

function extractConflictNumbers(info: ApiErrorInfo): { required: number | null; apiMembers: number | null } {
  const text = info.message || '';
  const requiredMatch = text.match(/(?:au moins|minimum(?: de)?|at least)\s+(\d+)\s*membres?/i);
  const apiMatch = text.match(/(?:tu en as|vous en avez|you have)\s+(\d+)/i);
  const details = isRecord(info.details) ? info.details : {};
  const nested = isRecord(details['error']) ? details['error'] : {};
  const candidates = (...values: unknown[]): number | null => {
    for (const value of values) {
      const parsed = memberCountValue(value);
      if (parsed !== null) return parsed;
    }
    return null;
  };
  return {
    required: candidates(details['required_members'], details['min_members'], details['required'], details['minMembers'], nested['required_members'], nested['min_members'], requiredMatch?.[1]),
    apiMembers: candidates(details['members'], details['member_count'], details['current_members'], details['currentMembers'], details['have'], nested['members'], nested['member_count'], apiMatch?.[1]),
  };
}

export interface PartnerErrorContext {
  guildMemberCount?: number | null;
}

/** Message lisible pour le staff, sans jamais recopier de secret ni de détail brut illimité. */
export function describePartnerError(error: unknown, context: PartnerErrorContext = {}): string {
  const info = readApiError(error);
  if (info.status === 429) {
    const wait = info.retryAfterSec !== null ? 'réessaie dans ' + formatRetryDelay(info.retryAfterSec) : 'réessaie dans quelques instants';
    return 'Cooldown API (429) : ' + wait + '.';
  }
  const cleaned = scrubPartnerSecrets(info.message).replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180);
  if (info.status === 409) {
    const conflict = extractConflictNumbers(info);
    const discord = positiveMemberCount(context.guildMemberCount);
    const details: string[] = [];
    if (conflict.required !== null) details.push('seuil requis : ' + membersLabel(conflict.required));
    if (conflict.apiMembers !== null || discord !== null) {
      details.push('Détail API : ' + (conflict.apiMembers !== null ? membersLabel(conflict.apiMembers) : 'non communiqué') + ' / Discord : ' + (discord !== null ? membersLabel(discord) : 'non communiqué'));
    }
    const base = cleaned ? 'Partenariat refusé (409) : ' + cleaned : 'Partenariat refusé (409) : effectif insuffisant.';
    const action = discord !== null ? ' Clique sur « Synchroniser ma fiche » pour renvoyer l’effectif Discord.' : ' Vérifie puis resynchronise ta fiche.';
    return (base + (details.length ? ' — ' + details.join(' ; ') : '') + action).slice(0, 600);
  }
  if (info.status === 401 || info.status === 403) return 'Accès API refusé (' + info.status + ') : vérifie la clé Partenariats.';
  if (info.status === 404) return 'Fiche introuvable (404).';
  if (info.status === 0) return cleaned ? 'API Partenariats injoignable : ' + cleaned : 'API Partenariats injoignable.';
  if (info.status !== null) return 'Erreur API (' + info.status + ') : ' + (cleaned || 'réponse inattendue.');
  return cleaned || 'Service partenariats indisponible.';
}

function safeStatus(runtime: PartnersPanelRuntime | null): PartnersRuntimeStatusLike | null {
  if (!runtime) return null;
  try {
    return runtime.status();
  } catch {
    return null;
  }
}

function apiStateLabel(status: PartnersRuntimeStatusLike | null): string {
  if (!status) return 'État API indisponible';
  const base = status.connected ? 'API connectée' : status.running ? 'API en attente' : 'API configurée';
  return base + (status.keyMasked ? ' · clé ' + status.keyMasked : '');
}

function pushProfileFields(fields: PanelFieldLike[], profile: PartnerProfileLike): void {
  if (typeof profile.name === 'string' && profile.name.trim()) {
    fields.push({ name: 'Nom', value: profile.name.trim().slice(0, 100), inline: true });
  }
  if (typeof profile.pub === 'string' && profile.pub.trim()) {
    const pub = formatPartnerPub(profile.pub, 1024);
    if (pub) fields.push({ name: 'Publicité', value: pub, inline: false });
  }
  if (typeof profile.invite === 'string' && profile.invite.trim()) {
    fields.push({ name: 'Invitation', value: profile.invite.trim().slice(0, 200), inline: true });
  }
  if (typeof profile.open === 'boolean') {
    fields.push({ name: 'Ouvert aux demandes', value: profile.open ? 'Oui' : 'Non', inline: true });
  }
  const members = profileMemberCount(profile);
  if (members !== null) fields.push({ name: 'Membres (API)', value: String(members), inline: true });
  if (typeof profile.min_members === 'number' && Number.isFinite(profile.min_members)) {
    fields.push({ name: 'Membres minimum', value: String(profile.min_members), inline: true });
  }
}

const PARTNER_PROFILE_CACHE_TTL_MS = 120_000;
const partnerProfileCache = new BoundedCache<{ profile: PartnerProfileLike | null; cachedAt: number }>({
  name: 'partners.profiles',
  ttlMs: PARTNER_PROFILE_CACHE_TTL_MS,
  maxEntries: 2000,
});

/** Mémorise la dernière fiche connue pour ouvrir le modal sans appel API bloquant. */
export function rememberPartnerProfile(guildId: string, profile: PartnerProfileLike | null, now = Date.now()): void {
  const key = String(guildId ?? '').trim();
  if (!key) return;
  const safe: PartnerProfileLike | null = profile
    ? {
        code: profile.code ?? null,
        guild_id: profile.guild_id,
        name: profile.name,
        members: profile.members,
        member_count: profile.member_count,
        online: profile.online,
        icon: profile.icon ?? null,
        invite: profile.invite ?? null,
        pub: profile.pub ?? null,
        open: profile.open,
        min_members: profile.min_members,
        new_code: profile.new_code,
      }
    : null;
  partnerProfileCache.set(key, { profile: safe, cachedAt: now }, now);
}

export function cachedPartnerProfile(
  guildId: string,
  now = Date.now(),
  ttlMs = PARTNER_PROFILE_CACHE_TTL_MS,
): PartnerProfileLike | null | undefined {
  const key = String(guildId ?? '').trim();
  const entry = partnerProfileCache.get(key, now);
  if (!entry) return undefined;
  if (now - entry.cachedAt > Math.max(0, ttlMs)) {
    partnerProfileCache.delete(key);
    return undefined;
  }
  return entry.profile;
}

export function clearPartnerProfileCache(): void {
  partnerProfileCache.clear();
}

export interface PartnerCodeRecallResult {
  ok: boolean;
  code?: string | null;
  message: string;
}

/** Rappel rapide du code serveur pour le staff, sans exposer la clé API. */
export async function recallPartnerCode(runtime: PartnersPanelRuntime | null, guildId: string): Promise<PartnerCodeRecallResult> {
  if (!runtime?.configured) return { ok: false, message: 'Service partenariats non configuré : ajoute VH_PARTNER_KEY.' };
  try {
    const result = await runtime.getServer(guildId);
    const profile = result.server ?? null;
    const code = normalizePartnerCodeInput(result.code ?? profile?.code ?? null);
    rememberPartnerProfile(guildId, profile);
    if (!code) return { ok: false, message: 'Code serveur indisponible : active d’abord ta fiche avec « Activer ma fiche ».' };
    const name = typeof profile?.name === 'string' && profile.name.trim() ? profile.name.trim().slice(0, 100) : '';
    return { ok: true, code, message: '📋 Code serveur' + (name ? ' — ' + name : '') + ' :\n\x60\x60\x60\n' + code + '\n\x60\x60\x60\nAppui long sur ce message pour copier le code.' };
  } catch (error) {
    const info = readApiError(error);
    if (info.status === 404) return { ok: false, message: 'Aucune fiche active : utilise « Activer ma fiche » pour obtenir ton code VH-XXXXXX.' };
    return { ok: false, message: describePartnerError(error) };
  }
}

export async function buildPartnersPanel(runtime: PartnersPanelRuntime | null, input: PartnersPanelInput): Promise<PartnersPanelPayload> {
  const configured = Boolean(runtime?.configured);
  const status = safeStatus(runtime);
  const requestedRaw = String(input.args[0] ?? '').trim();
  const requestedCode = normalizePartnerCodeInput(requestedRaw);
  const fields: PanelFieldLike[] = [];
  const baseDescription = 'Panneau guidé : bloc 1 Ma fiche, bloc 2 Salons & Mention, bloc 3 Actions ci-dessous.';
  let actionCode: string | null = null;
  const channels = normalizePartnerChannelSettings(input.settings ?? null);
  const invalidRequested = Boolean(requestedRaw && !requestedCode);

  // Fiche du serveur courant : GET puis, sur 404 uniquement, création automatique via PUT.
  let ownProfile: PartnerProfileLike | null = null;
  let ownCode: string | null = null;
  let ownError: unknown = null;
  let activationRequired = false;
  let created = false;
  let autoInviteWarning: string | null = null;

  if (configured && runtime && !invalidRequested) {
    try {
      const result = await runtime.getServer(input.guildId);
      ownProfile = result.server ?? null;
      ownCode = normalizePartnerCodeInput(result.code ?? ownProfile?.code ?? null);
      rememberPartnerProfile(input.guildId, ownProfile);
    } catch (error) {
      const info = readApiError(error);
      if (info.status === 404) {
        const putServer = runtime.putServer;
        if (typeof putServer === 'function') {
          try {
            const autoInvite = await resolvePartnerInvite(null, input.inviteProvider);
            if (autoInvite.warning) autoInviteWarning = autoInvite.warning;
            const made = await putServer.call(runtime, input.guildId, buildPartnerActivationPayload({ guildId: input.guildId, guildName: input.guildName, guildMemberCount: input.guildMemberCount, invite: autoInvite.invite }));
            if (made && made.ok !== false) {
              ownCode = normalizePartnerCodeInput(made.code ?? made.server?.code ?? null);
              const madeProfile = made.server ?? null;
              ownProfile = madeProfile
                ? { ...madeProfile, ...(autoInvite.invite && !madeProfile.invite ? { invite: autoInvite.invite } : {}) }
                : autoInvite.invite
                  ? { code: made.code ?? null, name: input.guildName, invite: autoInvite.invite }
                  : null;
              created = Boolean(ownCode);
            }
            if (!created) activationRequired = true;
          } catch (createError) {
            ownError = createError;
            activationRequired = true;
          }
        } else {
          activationRequired = true;
        }
        rememberPartnerProfile(input.guildId, ownProfile);
      } else {
        ownError = error;
      }
    }
  }

  const discordMembers = positiveMemberCount(input.guildMemberCount);
  const apiMembers = profileMemberCount(ownProfile);
  const resyncNeeded = Boolean(configured && runtime && ownCode && !activationRequired && !ownError && !requestedCode && !invalidRequested && discordMembers !== null && (apiMembers === null || apiMembers !== discordMembers));
  const descriptionParts: string[] = [];
  if (ownCode) descriptionParts.push('Code de ce serveur : ' + ownCode);
  descriptionParts.push(baseDescription);
  if (created) descriptionParts.push('Fiche activée automatiquement avec le code ' + ownCode + '.');
  if (autoInviteWarning) descriptionParts.push('Invitation automatique indisponible : ' + autoInviteWarning);
  if (ownCode && !requestedCode && !invalidRequested) {
    descriptionParts.push('📢 Code serveur à partager :\n\x60\x60\x60\n' + ownCode + '\n\x60\x60\x60\nUtilise le bouton « Rappeler le code » pour le copier rapidement.');
  }
  const description = descriptionParts.join('\n\n');

  fields.push(
    { name: 'Salon annonces', value: channels.salon_annonces ? '<#' + channels.salon_annonces + '>' : 'Non configuré', inline: true },
    { name: 'Salon staff', value: channels.salon_staff ? '<#' + channels.salon_staff + '>' : 'Non configuré', inline: true },
    { name: 'Mention annonce', value: channels.mention === 'none' ? 'Aucune' : channels.mention === 'here' ? '@here' : '@everyone', inline: true },
  );

  if (!configured) {
    fields.push({ name: 'Statut', value: 'Service non configuré (clé API absente).', inline: true });
  } else if (invalidRequested) {
    fields.push({ name: 'Code', value: scrubPartnerSecrets(requestedRaw).slice(0, 32), inline: true });
    fields.push({ name: 'Statut', value: 'Code invalide : format VH-XXXXXX attendu.', inline: true });
  } else if (requestedCode && runtime) {
    actionCode = requestedCode;
    fields.push({ name: 'Code', value: requestedCode, inline: true });
    try {
      const result = await runtime.lookup(requestedCode);
      const server = result.server;
      if (!server) {
        fields.push({ name: 'Statut', value: 'Partenaire introuvable.', inline: true });
      } else {
        fields.push({ name: 'Statut', value: server.open === false ? 'Fermé aux demandes' : 'Ouvert aux demandes', inline: true });
        fields.push({ name: 'Serveur partenaire', value: String(server.name || 'Serveur partenaire').slice(0, 100), inline: true });
        const serverMembers = memberCountValue(server.members) ?? memberCountValue(server.member_count);
        if (serverMembers !== null) fields.push({ name: 'Membres', value: String(serverMembers), inline: true });
        if (typeof server.online === 'number') fields.push({ name: 'En ligne', value: String(server.online), inline: true });
        if (typeof server.min_members === 'number' && server.min_members > 0) fields.push({ name: 'Membres minimum', value: String(server.min_members), inline: true });
        if (typeof server.pub === 'string' && server.pub.trim()) {
          const pub = formatPartnerPub(server.pub, 1024);
          if (pub) fields.push({ name: 'Publicité', value: pub, inline: false });
        }
      }
    } catch (error) {
      fields.push({ name: 'Statut', value: describePartnerError(error, { guildMemberCount: input.guildMemberCount }), inline: true });
    }
  } else if (runtime) {
    if (ownError) {
      fields.push({ name: 'Code', value: 'Indisponible', inline: true });
      fields.push({ name: 'Fiche', value: 'Statut réel indisponible.', inline: true });
      fields.push({ name: 'Statut', value: describePartnerError(ownError, { guildMemberCount: input.guildMemberCount }), inline: true });
    } else if (ownCode) {
      fields.push({ name: 'Code', value: ownCode, inline: true });
      fields.push({ name: 'Code serveur (à copier)', value: '\x60' + ownCode + '\x60\nBouton « Rappeler le code » pour le staff.', inline: false });
      fields.push({ name: 'Fiche', value: created ? 'Créée automatiquement' : 'Publiée', inline: true });
      if (ownProfile) pushProfileFields(fields, ownProfile);
      if (!fields.some((field) => field.name === 'Membres (API)')) {
        fields.push({ name: 'Membres (API)', value: apiMembers !== null ? String(apiMembers) : 'Non communiqué', inline: true });
      }
      if (discordMembers !== null) fields.push({ name: 'Effectif Discord', value: String(discordMembers), inline: true });
      if (resyncNeeded) {
        fields.push({ name: 'Resynchronisation', value: 'Écart entre la fiche API et Discord : utilise « Synchroniser ma fiche ».', inline: false });
      }
      if (!fields.some((field) => field.name === 'Membres minimum')) {
        const minMembers = typeof ownProfile?.min_members === 'number' ? String(ownProfile.min_members) : '0';
        fields.push({ name: 'Membres minimum', value: minMembers, inline: true });
      }
      if (!fields.some((field) => field.name === 'Invitation')) {
        fields.push({ name: 'Invitation', value: ownProfile?.invite ? String(ownProfile.invite).slice(0, 200) : 'Non définie', inline: true });
      }
      fields.push({ name: 'Statut', value: apiStateLabel(status), inline: true });
    } else {
      fields.push({ name: 'Code', value: 'Non inscrit', inline: true });
      fields.push({ name: 'Fiche', value: activationRequired ? 'Activation requise' : 'Non publiée', inline: true });
      fields.push({ name: 'Statut', value: apiStateLabel(status), inline: true });
    }
    if (status) {
      fields.push({ name: 'Partenariats actifs', value: String(status.activeLinks), inline: true });
      fields.push({ name: 'Demandes en attente', value: String(status.pendingRequests), inline: true });
    }
  }

  // Bloc 3 — actions guidées : cinq boutons explicites, libellés fixes.
  const actionButtons: PanelButtonInput[] = [
    {
      id: 'partenariat:modifier',
      label: 'Modifier ma fiche',
      emoji: '✏️',
      style: 'primary',
      disabled: !configured || !input.memberCanManage,
    },
    {
      id: requestedCode ? 'partenariat:demander:' + requestedCode : 'partenariat:proposer',
      label: 'Demander un partenariat',
      emoji: '🤝',
      style: 'success',
      disabled: !configured || !input.memberCanManage,
    },
    { id: 'partenariat:liste', label: 'Demandes & partenaires', emoji: '📋', style: 'secondary' },
    { id: 'partenariat:apercu', label: 'Aperçu de ma pub', emoji: '👁️', style: 'secondary' },
    { id: 'partenariat:refresh' + (actionCode ? ':' + actionCode : ''), label: 'Actualiser', emoji: '🔄', style: 'secondary' },
  ];
  const buttonRows: ActionRowBuilder<ButtonBuilder>[] = [buttonRow(actionButtons)];
  const secondaryButtons: PanelButtonInput[] = [];
  if (resyncNeeded && input.memberCanManage) {
    secondaryButtons.push({ id: 'partenariat:resync', label: 'Synchroniser ma fiche', emoji: '🔄', style: 'primary' });
  }
  if (ownCode && configured && input.memberCanManage && !requestedCode && !invalidRequested) {
    secondaryButtons.push({ id: 'partenariat:code', label: 'Rappeler le code', emoji: '📋', style: 'secondary' });
  }
  if (secondaryButtons.length) buttonRows.push(buttonRow(secondaryButtons));
  if (activationRequired && configured && input.memberCanManage) {
    buttonRows.push(buttonRow([{ id: 'partenariat:activer', label: 'Activer ma fiche', emoji: '✨', style: 'primary' }]));
  }
  return panelPayload(
    createPanelCard({
      title: 'Partenariats inter-serveurs',
      domain: 'accueil',
      description,
      fields,
      footer: 'n0mit GestionBot -Ext · partenariats',
    }),
    [
      channelSelectRow({ id: 'partenariat:salon:annonces', placeholder: 'Salon des annonces', minValues: 0, maxValues: 1, disabled: !input.memberCanManage }),
      channelSelectRow({ id: 'partenariat:salon:staff', placeholder: 'Salon du staff', minValues: 0, maxValues: 1, disabled: !input.memberCanManage }),
      selectRow({
        id: 'partenariat:mention',
        placeholder: 'Mention des annonces',
        disabled: !input.memberCanManage,
        options: [
          { value: 'none', label: 'Aucune mention', description: 'Publier sans mention', emoji: '🔕', default: channels.mention === 'none' },
          { value: 'here', label: 'Mention @here', description: 'Prévenir les membres en ligne', emoji: '📣', default: channels.mention === 'here' },
          { value: 'everyone', label: 'Mention @everyone', description: 'Prévenir tout le serveur', emoji: '📢', default: channels.mention === 'everyone' },
        ],
      }),
      ...buttonRows,
    ],
  );
}

export type PartnerLinkActionName = 'accepter' | 'refuser' | 'rompre';

/** Exécute Accepter / Refuser / Rompre sur un lien ou une demande, sans jamais exposer la clé. */
export async function performPartnerLinkAction(
  runtime: PartnersPanelRuntime | null,
  guildId: string,
  action: PartnerLinkActionName,
  linkId: number | string,
  by?: string,
): Promise<{ ok: boolean; message: string }> {
  if (!runtime?.configured) return { ok: false, message: 'Service partenariats non configuré : ajoute VH_PARTNER_KEY.' };
  const method = action === 'accepter' ? runtime.accept : action === 'refuser' ? runtime.refuse : runtime.endLink;
  if (typeof method !== 'function') return { ok: false, message: 'Action Partenariats indisponible.' };
  const id = Number.isFinite(Number(linkId)) ? Number(linkId) : String(linkId);
  try {
    const result = await method.call(runtime, id, { guild_id: guildId, ...(by ? { by } : {}) });
    if (result && result.ok === false) return { ok: false, message: 'Action refusée par l API Partenariats.' };
    const done = action === 'accepter' ? 'Demande acceptée : partenariat actif.' : action === 'refuser' ? 'Demande refusée.' : 'Partenariat rompu.';
    return { ok: true, message: done };
  } catch (error) {
    return { ok: false, message: describePartnerError(error) };
  }
}

/** Aperçu de la pub réelle du serveur courant (multiligne, mentions neutralisées). */
export async function previewPartnerOwnPub(
  runtime: PartnersPanelRuntime | null,
  guildId: string,
): Promise<{ ok: boolean; message: string }> {
  if (!runtime?.configured) return { ok: false, message: 'Service partenariats non configuré : ajoute VH_PARTNER_KEY.' };
  const empty = 'Aucune publicité enregistrée. Utilise « Modifier ma fiche » pour en ajouter une.';
  try {
    const result = await runtime.getServer(guildId);
    const text = formatPartnerPub(result.server?.pub ?? '', 1024);
    return { ok: true, message: text || empty };
  } catch (error) {
    const info = readApiError(error);
    if (info.status === 404) return { ok: true, message: empty };
    return { ok: false, message: describePartnerError(error) };
  }
}

export async function dispatchPartnersCommand(runtime: PartnersPanelRuntime | null, input: PartnersPanelInput): Promise<PartnersPanelPayload> {
  return buildPartnersPanel(runtime, input);
}

export async function buildPartnersLinksPanel(runtime: PartnersPanelRuntime | null, guildId: string): Promise<PartnersPanelPayload> {
  const configured = Boolean(runtime?.configured);
  const status = safeStatus(runtime);
  let links: PartnerLinkLike[] = [];
  let requests: PartnerLinkLike[] = status?.requests ?? [];
  let linksError: unknown = null;
  if (runtime && configured) {
    try {
      const result = await runtime.listLinks(guildId, 'active');
      links = result.links ?? [];
    } catch (error) {
      linksError = error;
      links = status?.links ?? [];
    }
    if (status && links.length === 0 && status.links.length > 0) links = status.links;
  }
  const label = (link: PartnerLinkLike) => {
    const peer = link.peer ?? {};
    return '• ' + String(peer.name || peer.code || link.code || 'Lien #' + link.id).slice(0, 90);
  };
  const activeText = links.length ? links.slice(0, 12).map(label).join('\n').slice(0, 1024) : 'Aucun partenariat actif.';
  const requestText = requests.length ? requests.slice(0, 12).map(label).join('\n').slice(0, 1024) : 'Aucune demande en attente.';
  const fields: PanelFieldLike[] = [
    { name: 'Partenariats actifs', value: activeText },
    { name: 'Demandes en attente', value: requestText },
  ];
  if (configured) fields.push({ name: 'Statut', value: linksError ? describePartnerError(linksError) : apiStateLabel(status), inline: true });
  const actionButtons: PanelButtonInput[] = [];
  for (const request of requests.slice(0, 3)) {
    const id = String(request.id);
    actionButtons.push({ id: 'partenariat:accepter:' + id, label: 'Accepter', emoji: '✅', style: 'success' });
    actionButtons.push({ id: 'partenariat:refuser:' + id, label: 'Refuser', emoji: '❌', style: 'danger' });
  }
  for (const link of links.slice(0, 3)) {
    actionButtons.push({ id: 'partenariat:rompre:' + String(link.id), label: 'Rompre', emoji: '🛑', style: 'danger' });
  }
  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  for (let index = 0; index < actionButtons.length; index += 5) {
    rows.push(buttonRow(actionButtons.slice(index, index + 5)));
  }
  rows.push(
    buttonRow([
      { id: 'partenariat:refresh', label: 'Retour', emoji: '↩️', style: 'secondary' },
      { id: 'partenariat:liste', label: 'Actualiser', emoji: '🔄', style: 'secondary' },
      { id: 'partenariat:proposer', label: 'Demander un partenariat', emoji: '🤝', style: 'primary', disabled: !configured },
    ]),
  );
  return panelPayload(
    createPanelCard({
      title: 'Demandes & partenaires',
      domain: 'accueil',
      description: configured ? 'Demandes en attente (Accepter / Refuser) et partenariats actifs (Rompre).' : 'Service non configuré (clé API absente).',
      fields,
      footer: 'n0mit GestionBot -Ext · partenariats',
    }),
    rows,
  );
}

export function buildPartnerRequestModal(): ModalBuilder {
  const input = new TextInputBuilder()
    .setCustomId('code')
    .setLabel('Code partenaire')
    .setPlaceholder('VH-XXXXXX')
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setMaxLength(12);
  return new ModalBuilder()
    .setCustomId('partenariat:code')
    .setTitle('Proposer un partenariat')
    .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
}

function modalRow(input: TextInputBuilder): ActionRowBuilder<TextInputBuilder> {
  return new ActionRowBuilder<TextInputBuilder>().addComponents(input);
}

function truncateInput(raw: unknown, max: number): string {
  const value = String(raw ?? '').trim();
  return value.length > max ? value.slice(0, max) : value;
}

/** Modal d'édition de la fiche : uniquement les cinq champs publics, jamais la clé API. */
export function buildPartnerEditModal(profile: PartnerProfileLike | null = null, fallbackName = ''): ModalBuilder {
  const nom = truncateInput(profile?.name ?? fallbackName, 100);
  const pub = truncateInput(profile?.pub ? neutralizeMassMentions(profile.pub) : '', 1000);
  const invite = truncateInput(profile?.invite ?? '', 200);
  const openValue = profile?.open === false ? 'non' : 'oui';
  const minValue = typeof profile?.min_members === 'number' && Number.isFinite(profile.min_members) ? String(profile.min_members) : '';

  const nameInput = new TextInputBuilder()
    .setCustomId('name')
    .setLabel('Nom du serveur')
    .setStyle(TextInputStyle.Short)
    .setMaxLength(100)
    .setRequired(true)
    .setPlaceholder('Nom affiché de ton serveur');
  if (nom) nameInput.setValue(nom);

  const pubInput = new TextInputBuilder()
    .setCustomId('pub')
    .setLabel('Publicité du serveur')
    .setStyle(TextInputStyle.Paragraph)
    .setMaxLength(1000)
    .setRequired(false)
    .setPlaceholder('Texte présenté aux serveurs partenaires');
  if (pub) pubInput.setValue(pub);

  const inviteInput = new TextInputBuilder()
    .setCustomId('invite')
    .setLabel('Invitation Discord')
    .setStyle(TextInputStyle.Short)
    .setMaxLength(200)
    .setRequired(false)
    .setPlaceholder('https://discord.gg/...');
  if (invite) inviteInput.setValue(invite);

  const openInput = new TextInputBuilder()
    .setCustomId('open')
    .setLabel('Ouvert aux demandes ?')
    .setStyle(TextInputStyle.Short)
    .setMaxLength(5)
    .setRequired(true)
    .setPlaceholder('oui ou non')
    .setValue(openValue);

  const minInput = new TextInputBuilder()
    .setCustomId('min_members')
    .setLabel('Membres minimum')
    .setStyle(TextInputStyle.Short)
    .setMaxLength(7)
    .setRequired(false)
    .setPlaceholder('0 = aucun seuil');
  if (minValue) minInput.setValue(minValue);

  return new ModalBuilder()
    .setCustomId('partenariat:fiche')
    .setTitle('Modifier la fiche')
    .addComponents(modalRow(nameInput))
    .addComponents(modalRow(pubInput))
    .addComponents(modalRow(inviteInput))
    .addComponents(modalRow(openInput))
    .addComponents(modalRow(minInput));
}

/** Charge la fiche réelle avant d'ouvrir le modal ; un 429 rend un message de cooldown clair. */
export async function preparePartnerEditModal(
  runtime: PartnersPanelRuntime | null,
  guildId: string,
  guildName = '',
): Promise<PartnerEditPreparation> {
  if (!runtime?.configured) {
    return { ok: false, message: 'Service partenariats non configuré : ajoute VH_PARTNER_KEY pour modifier la fiche.' };
  }
  let profile: PartnerProfileLike | null = null;
  try {
    const result = await runtime.getServer(guildId);
    profile = result.server ?? null;
  } catch (error) {
    const info = readApiError(error);
    if (info.status !== 404) return { ok: false, message: describePartnerError(error) };
    profile = null;
  }
  return { ok: true, modal: buildPartnerEditModal(profile, guildName) };
}

/** Variante immédiate : ouvre le modal avec la dernière fiche connue, sans attendre l'API. */
export function buildCachedPartnerEditModal(
  runtime: PartnersPanelRuntime | null,
  guildId: string,
  guildName = '',
): PartnerEditPreparation {
  if (!runtime?.configured) {
    return { ok: false, message: 'Service partenariats non configuré : ajoute VH_PARTNER_KEY pour modifier la fiche.' };
  }
  const profile = cachedPartnerProfile(guildId) ?? null;
  return { ok: true, modal: buildPartnerEditModal(profile, guildName) };
}

export function parsePartnerFicheForm(raw: Record<string, unknown>): PartnerFicheParseResult {
  const name = String(raw['name'] ?? '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!name) return { ok: false, message: 'Nom du serveur obligatoire.' };
  if (name.length > 100) return { ok: false, message: 'Nom du serveur : 100 caractères maximum.' };

  const rawPub = String(raw['pub'] ?? '').trim();
  if (rawPub.length > 1000) return { ok: false, message: 'Publicité : 1000 caractères maximum.' };
  const pub = rawPub ? neutralizeMassMentions(rawPub) : null;

  const rawInvite = String(raw['invite'] ?? '').trim();
  let invite: string | null = null;
  if (rawInvite) {
    if (rawInvite.length > 200) return { ok: false, message: 'Invitation : 200 caractères maximum.' };
    if (!isValidPartnerInviteUrl(rawInvite)) {
      return { ok: false, message: 'Invitation Discord invalide : utilise https://discord.gg/... .' };
    }
    invite = rawInvite;
  }

  const rawOpen = String(raw['open'] ?? '').trim().toLowerCase();
  let open: boolean;
  if (['oui', 'yes', 'true', '1', 'o', 'y'].includes(rawOpen)) open = true;
  else if (['non', 'no', 'false', '0', 'n'].includes(rawOpen)) open = false;
  else return { ok: false, message: 'Ouverture : réponds oui ou non.' };

  const rawMin = String(raw['min_members'] ?? '').trim();
  let minMembers = 0;
  if (rawMin) {
    if (!/^\d{1,7}$/.test(rawMin)) return { ok: false, message: 'Membres minimum : nombre entier attendu.' };
    minMembers = Number(rawMin);
    if (!Number.isSafeInteger(minMembers) || minMembers > 1000000) {
      return { ok: false, message: 'Membres minimum : nombre entier entre 0 et 1000000 attendu.' };
    }
  }

  return { ok: true, value: { name, pub, invite, open, min_members: minMembers } };
}

function buildPartnerActivationPayload(input: { guildId: string; guildName?: string; guildMemberCount?: number; invite?: string | null }): PartnerServerCreateInput {
  const name = String(input.guildName ?? '').trim().slice(0, 100) || 'Serveur ' + String(input.guildId).slice(-4);
  const payload: PartnerServerCreateInput = { name, open: true, min_members: 0 };
  const invite = typeof input.invite === 'string' && input.invite.trim() ? input.invite.trim().slice(0, 200) : null;
  if (invite && isValidPartnerInviteUrl(invite)) payload.invite = invite;
  return withMemberCountFields(payload, input.guildMemberCount);
}

/** Bouton « Activer ma fiche » : PUT /v1/partners/servers/{guild_id} avec nom, membres, open:true, min_members:0. */
export async function performPartnerActivation(
  runtime: PartnersPanelRuntime | null,
  input: { guildId: string; guildName?: string; guildMemberCount?: number; invite?: string | null; inviteProvider?: PartnerInviteProvider },
): Promise<PartnerFicheUpdateResult> {
  if (!runtime?.configured) return { ok: false, message: 'Service partenariats non configuré : ajoute VH_PARTNER_KEY pour activer la fiche.' };
  const putServer = runtime.putServer;
  if (typeof putServer !== 'function') return { ok: false, message: 'Activation de la fiche indisponible.' };
  const autoInvite = await resolvePartnerInvite(input.invite ?? null, input.inviteProvider);
  try {
    const result = await putServer.call(runtime, input.guildId, buildPartnerActivationPayload({ guildId: input.guildId, guildName: input.guildName, guildMemberCount: input.guildMemberCount, invite: autoInvite.invite }));
    if (result && result.ok === false) return { ok: false, message: 'Activation refusée par l API Partenariats.' };
    const code = normalizePartnerCodeInput(result?.code ?? result?.server?.code ?? null);
    const output: PartnerFicheUpdateResult = { ok: true, message: partnerMutationMessage('Fiche activée' + (code ? ' · ' + code : ''), autoInvite) };
    if (code) output.code = code;
    if (autoInvite.generated && autoInvite.invite) {
      output.invite = autoInvite.invite;
      output.inviteGenerated = true;
    }
    return output;
  } catch (error) {
    return { ok: false, message: describePartnerError(error, { guildMemberCount: input.guildMemberCount }) };
  }
}

/** Envoie la fiche via PUT /v1/partners/servers/{guild_id} et rend un message sans secret. */
export async function performPartnerFicheUpdate(
  runtime: PartnersPanelRuntime | null,
  guildId: string,
  raw: Record<string, unknown>,
  guildMemberCount?: number,
  inviteProvider?: PartnerInviteProvider,
): Promise<PartnerFicheUpdateResult> {
  if (!runtime?.configured) {
    return { ok: false, message: 'Service partenariats non configuré : ajoute VH_PARTNER_KEY pour modifier la fiche.' };
  }
  const putServer = runtime.putServer;
  if (typeof putServer !== 'function') {
    return { ok: false, message: 'Mise à jour de la fiche indisponible.' };
  }
  const parsed = parsePartnerFicheForm(raw);
  if (!parsed.ok) return { ok: false, message: parsed.message };
  const autoInvite = await resolvePartnerInvite(parsed.value.invite, inviteProvider);
  try {
    const payload = withMemberCountFields({ ...parsed.value, invite: autoInvite.invite }, guildMemberCount);
    const result = await putServer.call(runtime, guildId, payload);
    if (result && result.ok === false) return { ok: false, message: 'Mise à jour refusée par l API Partenariats.' };
    const code = normalizePartnerCodeInput(result?.code ?? result?.server?.code ?? null);
    const output: PartnerFicheUpdateResult = { ok: true, message: partnerMutationMessage('Fiche mise à jour' + (code ? ' · ' + code : ''), autoInvite) };
    if (code) output.code = code;
    if (autoInvite.generated && autoInvite.invite) {
      output.invite = autoInvite.invite;
      output.inviteGenerated = true;
    }
    return output;
  } catch (error) {
    return { ok: false, message: describePartnerError(error, { guildMemberCount }) };
  }
}

export interface PartnerResyncInput {
  guildId: string;
  guildName?: string;
  guildMemberCount?: number;
  /** Utilisé par Actualiser : ne fait aucun PUT si l'effectif API est déjà à jour. */
  onlyIfStale?: boolean;
  inviteProvider?: PartnerInviteProvider;
}

function buildPartnerResyncPayload(profile: PartnerProfileLike | null, input: PartnerResyncInput, members: number, inviteOverride?: string | null): PartnerFicheUpdate {
  const name = String(profile?.name ?? input.guildName ?? '').trim().slice(0, 100) || 'Serveur ' + String(input.guildId).slice(-4);
  const pub = typeof profile?.pub === 'string' ? profile.pub : null;
  const rawInvite = inviteOverride !== undefined ? inviteOverride : typeof profile?.invite === 'string' ? profile.invite : null;
  const invite = rawInvite && isValidPartnerInviteUrl(rawInvite) ? rawInvite.trim().slice(0, 200) : null;
  const open = profile?.open !== false;
  const min = typeof profile?.min_members === 'number' && Number.isFinite(profile.min_members) && profile.min_members >= 0 ? Math.floor(profile.min_members) : 0;
  return withMemberCountFields({ name, pub, invite, open, min_members: min }, members);
}

/** Renvoie l'effectif Discord vers PUT en conservant tous les champs publics de la fiche. */
export async function performPartnerResync(
  runtime: PartnersPanelRuntime | null,
  input: PartnerResyncInput,
): Promise<PartnerResyncResult> {
  if (!runtime?.configured) return { ok: false, message: 'Service partenariats non configuré : ajoute VH_PARTNER_KEY pour resynchroniser la fiche.' };
  const putServer = runtime.putServer;
  if (typeof putServer !== 'function') return { ok: false, message: 'Resynchronisation de la fiche indisponible.' };
  const members = positiveMemberCount(input.guildMemberCount);
  if (members === null) return { ok: false, message: 'Effectif Discord indisponible : réessaie dans quelques instants.' };
  try {
    let existing: PartnerProfileLike | null = null;
    let code: string | null = null;
    try {
      const got = await runtime.getServer(input.guildId);
      existing = got.server ?? null;
      code = normalizePartnerCodeInput(got.code ?? existing?.code ?? null);
    } catch (error) {
      const info = readApiError(error);
      if (info.status !== 404) return { ok: false, message: describePartnerError(error, { guildMemberCount: members }) };
      const autoInvite = await resolvePartnerInvite(null, input.inviteProvider);
      const made = await putServer.call(runtime, input.guildId, buildPartnerActivationPayload({ guildId: input.guildId, guildName: input.guildName, guildMemberCount: members, invite: autoInvite.invite }));
      if (made && made.ok === false) return { ok: false, message: 'Resynchronisation refusée par l API Partenariats.' };
      const madeCode = normalizePartnerCodeInput(made?.code ?? made?.server?.code ?? null);
      const profile: PartnerProfileLike = {
        ...(made?.server ?? {}),
        guild_id: input.guildId,
        name: made?.server?.name ?? input.guildName,
        code: madeCode,
        invite: autoInvite.invite ?? made?.server?.invite ?? null,
        members,
        member_count: members,
      };
      rememberPartnerProfile(input.guildId, profile);
      const output: PartnerResyncResult = { ok: true, message: partnerMutationMessage('Fiche créée et resynchronisée : ' + membersLabel(members) + (madeCode ? ' · ' + madeCode : ''), autoInvite), changed: true };
      if (madeCode) output.code = madeCode;
      if (autoInvite.generated && autoInvite.invite) {
        output.invite = autoInvite.invite;
        output.inviteGenerated = true;
      }
      return output;
    }
    const current = profileMemberCount(existing);
    if (input.onlyIfStale && current === members) {
      const output: PartnerResyncResult = { ok: true, message: 'Fiche déjà à jour : ' + membersLabel(members) + (code ? ' · ' + code : '') + '.', changed: false };
      if (code) output.code = code;
      return output;
    }
    const currentInvite = typeof existing?.invite === 'string' ? existing.invite : null;
    const autoInvite = await resolvePartnerInvite(currentInvite, input.inviteProvider);
    const payload = buildPartnerResyncPayload(existing, input, members, autoInvite.invite);
    const made = await putServer.call(runtime, input.guildId, payload);
    if (made && made.ok === false) return { ok: false, message: 'Resynchronisation refusée par l API Partenariats.' };
    const finalCode = normalizePartnerCodeInput(made?.code ?? made?.server?.code ?? code);
    rememberPartnerProfile(input.guildId, {
      ...(existing ?? {}),
      name: payload.name,
      pub: payload.pub,
      invite: payload.invite,
      open: payload.open,
      min_members: payload.min_members,
      code: finalCode,
      guild_id: input.guildId,
      members,
      member_count: members,
    });
    const output: PartnerResyncResult = {
      ok: true,
      message: partnerMutationMessage('Fiche resynchronisée : ' + membersLabel(members) + (members === 1 ? ' envoyé' : ' envoyés') + ' à l’API' + (finalCode ? ' · ' + finalCode : '') + '. Relance la demande de partenariat', autoInvite),
      changed: true,
    };
    if (finalCode) output.code = finalCode;
    if (autoInvite.generated && autoInvite.invite) {
      output.invite = autoInvite.invite;
      output.inviteGenerated = true;
    }
    return output;
  } catch (error) {
    return { ok: false, message: describePartnerError(error, { guildMemberCount: members }) };
  }
}

export interface PartnerRequestResult {
  ok: boolean;
  message: string;
  resync?: boolean;
}

export async function performPartnerRequest(
  runtime: PartnersPanelRuntime | null,
  guildId: string,
  rawCode: string,
  by?: string,
  guildMemberCount?: number,
): Promise<PartnerRequestResult> {
  if (!runtime?.configured) return { ok: false, message: 'Service partenariats non configuré : ajoute VH_PARTNER_KEY pour activer les demandes.' };
  const code = normalizePartnerCodeInput(rawCode);
  if (!code) return { ok: false, message: 'Code invalide : format VH-XXXXXX attendu.' };
  try {
    await runtime.propose({ guild_id: guildId, code, ...(by ? { by } : {}) });
    return { ok: true, message: 'Demande de partenariat envoyée pour ' + code + '.' };
  } catch (error) {
    const info = readApiError(error);
    const result: PartnerRequestResult = { ok: false, message: describePartnerError(error, { guildMemberCount }) };
    if (info.status === 409) result.resync = true;
    return result;
  }
}

export async function dispatchPartnersPrefixMessage(
  runtime: PartnersPanelRuntime | null,
  content: string,
  prefix: string,
  input: Omit<PartnersPanelInput, 'args'>,
): Promise<PartnersPanelPayload | null> {
  const route = routePrefixMessage(content, prefix);
  if (!route || route.name !== 'partenariat') return null;
  return dispatchPartnersCommand(runtime, { ...input, args: route.args });
}
