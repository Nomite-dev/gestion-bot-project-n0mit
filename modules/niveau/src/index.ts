import { defineModule, type EventDefinition, type ModuleContext } from '@nomite/sdk';
import { prisma } from '@nomite/database';
import { EmbedBuilder, SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import { z } from 'zod';
import { formatLevelProgress, levelProgress, rankLevels } from './level';
import { processMessageXp } from './ledger';
import { createPrismaEconomyStore } from '@nomite/economy';
import { createPrismaLevelLedgerStore } from './prisma-store';
import { syncLevelEconomyRewards } from './economy-bridge';
import { isMissingXpTableError } from './xp-table';

const settingsSchema = z.object({
  xpPerMessage: z.number().int().min(1).max(100).default(15),
  cooldownSeconds: z.number().int().min(0).max(3600).default(60),
  dailyCap: z.number().int().min(0).max(10000).default(300),
  minLength: z.number().int().min(1).max(500).default(3),
  rewards: z.array(z.object({ level: z.number().int().min(2).max(1000), roleId: z.string().min(1).max(64) })).max(50).default([]),
  economyRewards: z.array(z.object({ level: z.number().int().min(2).max(1000), coins: z.number().int().min(1).max(1000000) })).max(50).default([]),
});

type NiveauSettings = z.infer<typeof settingsSchema>;

/** Garde-fou : si la table XP n est pas activée, un seul avertissement explicite au lieu d une tempête de logs. */
let xpTableWarned = false;

const messageXpEvent: EventDefinition<'messageCreate'> = {
  event: 'messageCreate',
  async execute(ctx, message) {
    if (!message.guild || message.author.bot) return;
    try {
      const settings = await ctx.getSettings<NiveauSettings>(message.guild.id);
      const store = createPrismaLevelLedgerStore(prisma);
      const member = await message.guild.members.fetch(message.author.id).catch(() => null);
      const content = message.content ?? '';
      const result = await processMessageXp(
        store,
        {
          botId: ctx.botId,
          guildId: message.guild.id,
          userId: message.author.id,
          messageId: message.id,
          content,
          isBot: message.author.bot,
          isCommand: content.trim().startsWith('/'),
        },
        settings.rewards ?? [],
        {
          now: new Date(),
          rules: {
            amountPerMessage: settings.xpPerMessage,
            cooldownMs: settings.cooldownSeconds * 1000,
            dailyCap: settings.dailyCap,
            minLength: settings.minLength,
          },
          applyRole: async (roleId) => {
            if (!member) return false;
            await member.roles.add(roleId, 'Récompense de niveau');
            return true;
          },
        },
      );
      const granted = result.rewards.filter((r) => r.granted);
      if (granted.length > 0) {
        ctx.logger.info('Récompense de niveau attribuée', {
          guildId: message.guild.id,
          userId: message.author.id,
          level: result.level,
          roles: granted.map((r) => r.roleId),
        });
      }
      if ((settings.economyRewards ?? []).length > 0) {
        const economyStore = createPrismaEconomyStore(prisma);
        const economyResult = await syncLevelEconomyRewards(
          economyStore,
          { botId: ctx.botId, guildId: message.guild.id, userId: message.author.id, xp: result.xp },
          settings.economyRewards ?? [],
        );
        const coinsGranted = economyResult.grants.filter((g) => g.status === 'granted');
        if (coinsGranted.length > 0) {
          ctx.logger.info('Récompense économique de niveau attribuée', {
            guildId: message.guild.id,
            userId: message.author.id,
            level: economyResult.level,
            coins: coinsGranted.reduce((sum, g) => sum + g.coins, 0),
          });
        }
      }
    } catch (err) {
      if (isMissingXpTableError(err)) {
        if (!xpTableWarned) {
          xpTableWarned = true;
          ctx.logger.warn('Table XP absente : appliquer prisma migrate deploy (table levels)', {
            guildId: message.guild.id,
            error: err instanceof Error ? err.message : String(err),
          });
        }
        return;
      }
      ctx.logger.warn('Attribution XP ignorée', {
        guildId: message.guild.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  },
};

const command = {
  data: new SlashCommandBuilder()
    .setName('progression')
    .setDescription('Affiche le niveau, les XP et la progression')
    .setDMPermission(false)
    .addUserOption((o) => o.setName('membre').setDescription('Membre à consulter (toi par défaut)')),

  async execute(interaction: ChatInputCommandInteraction, ctx: ModuleContext) {
    const guild = interaction.guild;
    if (!guild) {
      await interaction.reply({ content: 'Commande réservée à un serveur.', ephemeral: true });
      return;
    }
    const target = interaction.options.getUser('membre') ?? interaction.user;
    const where = { botId: ctx.botId, guildId: guild.id };
    const row = await prisma.level.findUnique({ where: { botId_guildId_userId: { ...where, userId: target.id } } }).catch(() => null);
    const xp = row?.xp ?? 0;
    const p = levelProgress(xp);
    const top = await prisma.level.findMany({ where, orderBy: { xp: 'desc' }, take: 10 }).catch(() => []);
    const ranked = rankLevels(top.map((r) => ({ userId: r.userId, xp: r.xp })));
    const rank = ranked.find((r) => r.userId === target.id)?.rank;
    const embed = new EmbedBuilder()
      .setColor(0x2f62f0)
      .setTitle('Niveau ' + p.level)
      .setDescription(formatLevelProgress(target.id, xp) + (rank ? '\nRang serveur : #' + rank : ''))
      .addFields(
        { name: 'XP total', value: String(p.xp), inline: true },
        { name: 'Prochain palier', value: p.xpNeeded + ' XP', inline: true },
        { name: 'Progression', value: p.percent + ' %', inline: true },
      );
    await interaction.reply({ embeds: [embed], ephemeral: true });
  },
};

export default defineModule({
  id: 'niveau',
  name: 'Niveaux — progression',
  version: '1.1.0',
  defaultEnabled: true,
  permissions: ['niveau.view'],
  settingsSchema,
  commands: [command],
  events: [messageXpEvent],
});
