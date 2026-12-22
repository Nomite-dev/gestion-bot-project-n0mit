import { EmbedBuilder, type Guild } from 'discord.js';
import { prisma } from '@nomite/database';
import { buildShardPartitionKey, buildShardPlan } from './sharding';
import { blacklistExtensionOnboardingField } from '@nomite/core';

/**
 * Onboarding d un serveur qui vient d ajouter le bot.
 * Regle : le bot reste en attente tant que le proprietaire n a pas choisi son prefixe.
 * Les etapes secondaires (salons) sont proposees mais facultatives.
 */
export const SETUP_VERSION = 2;
export const PREFIX_STEP = 'prefix';
export const OPTIONAL_STEPS = ['accueil', 'journal'] as const;
export const SETUP_EXEMPT = new Set(['aide', 'help', 'prefixe', 'config', 'setup', 'langue', 'licence', 'responsable', 'owner', 'version']);

export type SetupNoticeDecision = 'up-to-date' | 'initialize' | 'notify' | 'deduped';

/** Decision pure de l onboarding post-MAJ, testable sans base. */
export function setupNoticeDecision(seen: number, alreadyNotified: boolean, current: number = SETUP_VERSION): SetupNoticeDecision {
  if (seen >= current) return 'up-to-date';
  if (seen <= 0) return 'initialize';
  return alreadyNotified ? 'deduped' : 'notify';
}

const MAX_PENDING = 2000;
const pending = new Set<string>();
const key = (botId: string, guildId: string) =>
  buildShardPartitionKey(guildId, buildShardPlan(), 'onboarding', botId) ?? botId + ':' + guildId;

export function isPending(botId: string, guildId: string): boolean {
  return pending.has(key(botId, guildId));
}

export function markPending(botId: string, guildId: string) {
  const entry = key(botId, guildId);
  if (!pending.has(entry)) {
    while (pending.size >= MAX_PENDING) {
      const oldest = pending.values().next().value;
      if (oldest === undefined) break;
      pending.delete(oldest);
    }
  }
  pending.add(entry);
}

export function clearPending(botId: string, guildId: string) {
  pending.delete(key(botId, guildId));
}

export async function loadPending(botId: string): Promise<string[]> {
  const rows = await prisma.guildConfig.findMany({ where: { botId, onboarded: false } }).catch(() => []);
  for (const r of rows) markPending(botId, r.guildId);
  return rows.map((r) => r.guildId);
}

export interface SetupEmbedOptions {
  blacklistApiConfigured?: boolean;
}

export function setupEmbed(botName: string, guildName: string, publicUrl: string, options: SetupEmbedOptions = {}) {
  return new EmbedBuilder()
    .setColor(0x2f62f0)
    .setTitle('👋 ' + botName + ' rejoint ' + guildName)
    .setDescription(
      'Trois minutes pour que tout soit carré, et le bot est opérationnel.\n' +
        'Seul le **propriétaire du serveur** peut faire cette configuration.',
    )
    .addFields(
      { name: '1. Préfixe (obligatoire)', value: 'Tape \u0060!prefixe .\u0060 ou \u0060/prefixe\u0060 pour choisir ton préfixe.', inline: false },
      { name: '2. Salons (recommandé)', value: 'Salon d\'accueil et salon de journal depuis le panneau, onglet Serveurs.', inline: false },
      { name: '3. Licence', value: 'Déjà attribuée et active, tu peux la retrouver avec \u0060!licence\u0060.', inline: false },
      blacklistExtensionOnboardingField(publicUrl, {
        apiConfigured: options.blacklistApiConfigured ?? Boolean(process.env.BLACKLIST_API_KEY && process.env.BLACKLIST_API_HMAC_SECRET),
      }),
    )
    .setFooter({ text: 'Le bot reste en veille tant que le préfixe n\'est pas défini · ' + publicUrl });
}

/** Message privé au propriétaire, repli dans le serveur si les MP sont fermes. */
export async function notifyOwner(botName: string, guild: Guild, publicUrl: string) {
  const owner = await guild.members.fetch(guild.ownerId).catch(() => null);
  if (owner) {
    const sent = await owner.send({ embeds: [setupEmbed(botName, guild.name, publicUrl)] }).catch(() => null);
    if (sent) return 'dm';
  }
  const channel = guild.systemChannel ?? [...guild.channels.cache.values()].find((c) => c.isTextBased() && c.permissionsFor(guild.members.me ?? guild.ownerId)?.has('SendMessages'));
  if (channel && 'send' in channel) {
    await (channel as { send: (p: unknown) => Promise<unknown> })
      .send({ content: '<@' + guild.ownerId + '>', embeds: [setupEmbed(botName, guild.name, publicUrl)] })
      .catch(() => {});
    return 'channel';
  }
  return 'none';
}

/** A l arrivee : on cree la configuration en attente et on previent le proprietaire. */
export async function onJoin(botId: string, botName: string, guild: Guild, publicUrl: string) {
  await prisma.guildConfig
    .upsert({
      where: { botId_guildId: { botId, guildId: guild.id } },
      update: { onboarded: false },
      create: { botId, guildId: guild.id, onboarded: false, lastReminderAt: new Date() },
    })
    .catch(() => {});
  markPending(botId, guild.id);
  return notifyOwner(botName, guild, publicUrl);
}

/** Relance toutes les 5 minutes tant que le prefixe manque, puis une fois par version. */
export async function sweep(botId: string, botName: string, guild: Guild, publicUrl: string) {
  const cfg = await prisma.guildConfig.findUnique({ where: { botId_guildId: { botId, guildId: guild.id } } }).catch(() => null);
  if (!cfg) return 'absent';

  if (!cfg.onboarded) {
    markPending(botId, guild.id);
    const last = cfg.lastReminderAt ? cfg.lastReminderAt.getTime() : 0;
    if (Date.now() - last < 5 * 60 * 1000) return 'attente';
    await prisma.guildConfig.update({ where: { botId_guildId: { botId, guildId: guild.id } }, data: { lastReminderAt: new Date() } }).catch(() => {});
    return notifyOwner(botName, guild, publicUrl);
  }

  clearPending(botId, guild.id);
  const moduleId = botId + ':setup';
  const row = await prisma.moduleSettings.findUnique({ where: { guildId_moduleId: { guildId: guild.id, moduleId } } }).catch(() => null);
  const seen = Number((row?.settings as { version?: number } | null)?.version ?? 0);
  if (seen >= SETUP_VERSION) return 'a jour';
  const noticeWhere = { botId_guildId_version: { botId, guildId: guild.id, version: SETUP_VERSION } };
  const already = seen > 0 ? await prisma.onboardingNotice.findUnique({ where: noticeWhere }).catch(() => null) : null;
  const decision = setupNoticeDecision(seen, Boolean(already));
  if (decision === 'deduped') {
    await prisma.moduleSettings
      .upsert({
        where: { guildId_moduleId: { guildId: guild.id, moduleId } },
        update: { settings: { version: SETUP_VERSION } },
        create: { guildId: guild.id, moduleId, enabled: true, settings: { version: SETUP_VERSION } },
      })
      .catch(() => {});
    return 'deja notifie';
  }
  let claimed = true;
  if (decision === 'notify') {
    claimed = await prisma.onboardingNotice.create({ data: { botId, guildId: guild.id, version: SETUP_VERSION } }).then(() => true).catch(() => false);
    if (claimed) {
      const owner = await guild.members.fetch(guild.ownerId).catch(() => null);
      await owner
        ?.send({
          embeds: [
            new EmbedBuilder()
              .setColor(0xf0a02f)
              .setTitle('Nouvelle étape de configuration')
              .setDescription('Une option ajoutée dans la dernière mise à jour n\'est pas encore réglée sur **' + guild.name + '**.\nTu as reçu ce message une seule fois ; il ne reviendra pas une fois réglé.')
              .addFields({ name: 'À faire', value: 'Panneau, onglet Serveurs, bouton Configurer.', inline: false })
              .setFooter({ text: 'Version de configuration ' + SETUP_VERSION }),
          ],
        })
        .catch(() => {});
    }
  }
  await prisma.moduleSettings
    .upsert({
      where: { guildId_moduleId: { guildId: guild.id, moduleId } },
      update: { settings: { version: SETUP_VERSION } },
      create: { guildId: guild.id, moduleId, enabled: true, settings: { version: SETUP_VERSION } },
    })
    .catch(() => {});
  if (decision === 'notify') return claimed ? 'notifie' : 'deja notifie';
  return 'initialise';
}

export function waitingEmbed(prefix: string) {
  return new EmbedBuilder()
    .setColor(0xf0a02f)
    .setTitle('Configuration en attente')
    .setDescription('Le bot n\'est pas encore activé sur ce serveur.\nLe propriétaire doit définir le préfixe : \u0060' + prefix + 'prefixe !\u0060 ou \u0060/prefixe\u0060.');
}
