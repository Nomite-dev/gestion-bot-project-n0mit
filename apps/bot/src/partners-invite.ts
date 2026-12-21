import { PermissionFlagsBits } from 'discord.js';

/** Contrat minimal d'un salon Discord pour créer une invitation (testable sans réseau). */
export interface PartnerInviteChannelLike {
  id?: string;
  name?: string;
  isTextBased?: () => boolean;
  permissionsFor?: (member: unknown) => { has?: (permission: bigint) => boolean } | null | undefined;
  createInvite?: (options: { maxAge?: number; maxUses?: number; unique?: boolean; reason?: string }) => Promise<{ url?: string; code?: string } | null | undefined>;
}

export interface PartnerInviteGuildLike {
  members?: { me?: { permissions?: { has?: (permission: bigint) => boolean } | null } | null } | null;
  channels?: {
    cache?: {
      values?: () => Iterable<PartnerInviteChannelLike>;
      get?: (id: string) => PartnerInviteChannelLike | null | undefined;
    };
  } | null;
  systemChannel?: PartnerInviteChannelLike | null;
}

export interface PartnerInviteOptions {
  preferredChannelIds?: Array<string | null | undefined>;
}

export type PartnerInviteFailureCode = 'bot_member_missing' | 'missing_permission' | 'no_channel' | 'discord_error' | 'invalid_invite';

export type PartnerInviteResult =
  | { ok: true; invite: string; channelId: string | null; channelName: string | null }
  | { ok: false; code: PartnerInviteFailureCode; message: string };

export type PartnerInviteProvider = () => Promise<PartnerInviteResult>;

const INVITE_PATTERN = /^(?:https?:\/\/)?(?:www\.)?(?:discord\.gg|discord(?:app)?\.com\/invite)\/[A-Za-z0-9-]{2,64}\/?$/i;

export function isValidPartnerInviteUrl(raw: unknown): boolean {
  const value = String(raw ?? '').trim();
  return Boolean(value) && value.length <= 200 && INVITE_PATTERN.test(value);
}

function failure(code: PartnerInviteFailureCode, message: string): PartnerInviteResult {
  return { ok: false, code, message };
}

function safeDiscordError(error: unknown): string {
  let message = error instanceof Error ? error.message : typeof error === 'string' ? error : 'erreur Discord';
  let code = '';
  if (error && typeof error === 'object') {
    const record = error as Record<string, unknown>;
    if (record['code'] !== undefined && record['code'] !== null) code = String(record['code']);
  }
  message = message
    .replace(/\b(?:Bot|Bearer)\s+[A-Za-z0-9._~+/=-]+/gi, '[masqué]')
    .replace(/vhp_[A-Za-z0-9._-]{4,}/g, 'vhp_••••••••')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
  const base = message || 'erreur Discord';
  return code && !base.includes(code) ? base + ' (code ' + code + ')' : base;
}

function inviteUrlOf(invite: { url?: string; code?: string } | null | undefined): string | null {
  if (!invite) return null;
  const rawUrl = typeof invite.url === 'string' ? invite.url.trim() : '';
  if (isValidPartnerInviteUrl(rawUrl)) return rawUrl;
  const code = typeof invite.code === 'string' ? invite.code.trim() : '';
  if (/^[A-Za-z0-9-]{2,64}$/.test(code)) {
    const built = 'https://discord.gg/' + code;
    if (isValidPartnerInviteUrl(built)) return built;
  }
  return null;
}

function candidateChannels(guild: PartnerInviteGuildLike, options: PartnerInviteOptions): PartnerInviteChannelLike[] {
  const seen = new Set<object>();
  const out: PartnerInviteChannelLike[] = [];
  const add = (channel: PartnerInviteChannelLike | null | undefined) => {
    if (!channel || typeof channel !== 'object' || seen.has(channel)) return;
    seen.add(channel);
    out.push(channel);
  };
  const cache = guild.channels?.cache;
  for (const id of options.preferredChannelIds ?? []) {
    const clean = String(id ?? '').trim();
    if (!clean) continue;
    try {
      add(cache?.get?.(clean));
    } catch {
      /* cache Discord indisponible : on essaie les autres salons */
    }
  }
  add(guild.systemChannel ?? null);
  try {
    const values = cache?.values?.();
    if (values) for (const channel of values) add(channel);
  } catch {
    /* liste des salons indisponible */
  }
  return out;
}

/** Crée une invitation permanente via l'API Discord, avec garde-fou CreateInstantInvite et repli clair. */
export async function createPartnerInvite(guild: PartnerInviteGuildLike, options: PartnerInviteOptions = {}): Promise<PartnerInviteResult> {
  const me = guild.members?.me ?? null;
  if (!me) {
    return failure('bot_member_missing', 'Invitation automatique impossible : membre du bot introuvable sur le serveur. Renseigne une invitation dans « Modifier ma fiche ».');
  }
  const guildPermissions = me.permissions;
  const guildAllowed = Boolean(guildPermissions && typeof guildPermissions.has === 'function' && guildPermissions.has(PermissionFlagsBits.CreateInstantInvite));
  const channels = candidateChannels(guild, options);
  const textChannels = channels.filter((channel) => {
    if (typeof channel.createInvite !== 'function') return false;
    try {
      return typeof channel.isTextBased === 'function' ? channel.isTextBased() : true;
    } catch {
      return false;
    }
  });
  if (!textChannels.length) {
    return failure('no_channel', 'Invitation automatique impossible : aucun salon texte accessible pour créer une invitation. Autorise « Créer une invitation » ou renseigne une invitation dans « Modifier ma fiche ».');
  }
  const allowedChannels = textChannels.filter((channel) => {
    if (typeof channel.permissionsFor === 'function') {
      try {
        const permissions = channel.permissionsFor(me);
        if (!permissions || typeof permissions.has !== 'function') return false;
        return permissions.has(PermissionFlagsBits.CreateInstantInvite);
      } catch {
        return false;
      }
    }
    return guildAllowed;
  });
  if (!allowedChannels.length) {
    return failure('missing_permission', 'Invitation automatique impossible : le bot n’a pas la permission « Créer une invitation » (CreateInstantInvite) dans un salon accessible. Ajoute-la dans les paramètres du serveur ou renseigne une invitation dans « Modifier ma fiche ».');
  }
  let lastError = '';
  for (const channel of allowedChannels) {
    try {
      const invite = await channel.createInvite!({
        maxAge: 0,
        maxUses: 0,
        unique: true,
        reason: 'Partenariat n0mit : invitation automatique',
      });
      const url = inviteUrlOf(invite);
      if (!url) {
        lastError = 'réponse Discord sans lien valide';
        continue;
      }
      return {
        ok: true,
        invite: url,
        channelId: typeof channel.id === 'string' ? channel.id : null,
        channelName: typeof channel.name === 'string' ? channel.name : null,
      };
    } catch (error) {
      lastError = safeDiscordError(error);
    }
  }
  return failure('discord_error', 'Invitation automatique refusée par Discord : ' + (lastError || 'erreur inconnue') + '. Ajoute la permission « Créer une invitation » ou renseigne une invitation dans « Modifier ma fiche ».');
}

/** Adaptateur pour bots.ts : le fournisseur ne contient aucun secret et n'expose que le lien créé. */
export function createPartnerInviteProvider(guild: PartnerInviteGuildLike, options: PartnerInviteOptions = {}): PartnerInviteProvider {
  return () => createPartnerInvite(guild, options);
}
