import { prisma } from '@nomite/database';
import type { BotRunner } from './bots';
import { VERSION } from './changelog';
import { visibleRuntimeModules } from './health-policy';

export { RUNTIME_MODULES } from './health-policy';

export interface ModuleHealth {
  id: string;
  version: string;
  cut: boolean;
}

/**
 * Alimente le champ modules de /health : les modules integres au bot, plus ceux
 * que le gestionnaire de modules a réellement chargés pour un bot en ligne.
 */
export async function moduleHealth(bots: BotRunner): Promise<ModuleHealth[]> {
  const live = bots.list().filter((b) => b.ready);
  if (!live.length) return [];
  const ids = live.map((b) => b.id);
  let version = VERSION;
  try {
    const rows = await prisma.bot.findMany({ where: { id: { in: ids } } });
    if (rows[0]?.version) version = rows[0].version;
  } catch { /* base indisponible : version par defaut */ }
  let off = new Set<string>();
  try {
    const rows = await prisma.botModule.findMany({ where: { botId: { in: ids }, enabled: false } });
    off = new Set(rows.map((r) => r.name));
  } catch { /* base indisponible : aucun module coupe */ }

  const loaded = bots.loadedModules();
  const loadedIds = new Set(loaded.map((m) => m.id));
  const out: ModuleHealth[] = visibleRuntimeModules(loadedIds).map((id) => ({ id, version, cut: off.has(id) }));
  const seen = new Set<string>(out.map((m) => m.id));
  for (const m of loaded) {
    if (seen.has(m.id)) continue;
    seen.add(m.id);
    out.push(m);
  }
  return out;
}

export type CheckState = 'ok' | 'absent' | 'casse';

export interface ConfigCheck {
  guild: string;
  guildId: string;
  zone: string;
  etat: CheckState;
  detail: string;
}

/**
 * Compare les identifiants enregistres en base avec les salons et roles reels
 * du serveur : canal d'accueil, canal de journal, reglement, roles a reaction.
 */
export async function diagnostics(bots: BotRunner, botId: string) {
  const guilds = bots.guildsOf(botId);
  if (!guilds.length) throw new Error('bot hors ligne ou aucun serveur');
  const name = bots.list().find((b) => b.id === botId)?.name ?? botId;
  const checks: ConfigCheck[] = [];

  for (const guild of guilds) {
    let channels: Array<{ id: string; name: string }> = [];
    let roles: Array<{ id: string; name: string }> = [];
    try { channels = bots.channelsOf(botId, guild.id); } catch { channels = []; }
    try { roles = bots.rolesOf(botId, guild.id); } catch { roles = []; }
    const channelOf = (id?: string | null) => (id ? channels.find((c) => c.id === id) ?? null : null);
    const roleOf = (id?: string | null) => (id ? roles.find((r) => r.id === id) ?? null : null);

    const cfg = await prisma.guildConfig
      .findUnique({ where: { botId_guildId: { botId, guildId: guild.id } } })
      .catch(() => null);

    const accueil = channelOf(cfg?.welcomeChannelId);
    checks.push({
      guild: guild.name, guildId: guild.id, zone: 'salon accueil',
      etat: !cfg?.welcomeChannelId ? 'absent' : accueil ? 'ok' : 'casse',
      detail: !cfg?.welcomeChannelId ? 'aucun salon enregistré'
        : accueil ? '#' + accueil.name
        : 'salon ' + cfg.welcomeChannelId + ' introuvable dans Discord',
    });

    const journal = channelOf(cfg?.logChannelId);
    checks.push({
      guild: guild.name, guildId: guild.id, zone: 'salon journal',
      etat: !cfg?.logChannelId ? 'absent' : journal ? 'ok' : 'casse',
      detail: !cfg?.logChannelId ? 'aucun salon enregistré'
        : journal ? '#' + journal.name
        : 'salon ' + cfg.logChannelId + ' introuvable dans Discord',
    });

    const reglement = await prisma.moduleSettings
      .findUnique({ where: { guildId_moduleId: { guildId: guild.id, moduleId: botId + ':reglement' } } })
      .catch(() => null);
    const rset = (reglement?.settings ?? {}) as Record<string, unknown>;
    if (!reglement) {
      checks.push({ guild: guild.name, guildId: guild.id, zone: 'règlement', etat: 'absent', detail: 'aucune configuration enregistrée' });
    } else {
      const rch = channelOf(typeof rset.channelId === 'string' ? rset.channelId : null);
      const rrole = roleOf(typeof rset.roleId === 'string' ? rset.roleId : null);
      checks.push({
        guild: guild.name, guildId: guild.id, zone: 'règlement salon',
        etat: rch ? 'ok' : 'casse',
        detail: rch ? '#' + rch.name : 'salon ' + String(rset.channelId ?? 'non renseigné') + ' introuvable',
      });
      checks.push({
        guild: guild.name, guildId: guild.id, zone: 'règlement rôle',
        etat: rrole ? 'ok' : 'casse',
        detail: rrole ? rrole.name : 'rôle ' + String(rset.roleId ?? 'non renseigné') + ' introuvable',
      });
    }

    const rrs = await prisma.reactionRole.findMany({ where: { botId, guildId: guild.id } }).catch(() => []);
    if (!rrs.length) {
      checks.push({ guild: guild.name, guildId: guild.id, zone: 'rôles à réaction', etat: 'absent', detail: 'aucun rôle à réaction configuré' });
    }
    for (const rr of rrs) {
      const role = roleOf(rr.roleId);
      const ch = channelOf(rr.channelId);
      checks.push({
        guild: guild.name, guildId: guild.id, zone: 'rôle à réaction ' + rr.emoji,
        etat: role && ch ? 'ok' : 'casse',
        detail: (role ? 'role ' + role.name : 'role ' + rr.roleId + ' introuvable') + ' / ' + (ch ? 'salon ' + ch.name : 'salon introuvable'),
      });
    }
  }

  const resume = {
    ok: checks.filter((c) => c.etat === 'ok').length,
    absent: checks.filter((c) => c.etat === 'absent').length,
    casse: checks.filter((c) => c.etat === 'casse').length,
  };
  return { bot: name, guilds: guilds.length, resume, checks };
}

/** Envoie un message de test dans le salon de journal pour prouver que la chaine fonctionne. */
export async function journalTest(bots: BotRunner, botId: string, guildId: string) {
  const cfg = await prisma.guildConfig
    .findUnique({ where: { botId_guildId: { botId, guildId } } })
    .catch(() => null);
  if (!cfg?.logChannelId) throw new Error('aucun salon de journal configuré');
  const out = await bots.announce(
    botId,
    guildId,
    cfg.logChannelId,
    'Test du journal envoyé depuis le panneau le ' + new Date().toISOString() + ' : si vous lisez ceci, le salon de journal est branché.',
  );
  return { channel: out.channel, channelId: cfg.logChannelId };
}
