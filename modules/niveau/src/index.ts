import { defineModule, type ModuleContext } from '@nomite/sdk';
import { prisma } from '@nomite/database';
import { EmbedBuilder, SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import { formatLevelProgress, levelProgress, rankLevels } from './level';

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
  version: '1.0.0',
  defaultEnabled: true,
  permissions: ['niveau.view'],
  commands: [command],
});
