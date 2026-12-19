import { defineModule, type ModuleContext } from '@nomite/sdk';
import { EmbedBuilder, PermissionFlagsBits, SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import { z } from 'zod';
import { formatClockMinutes, nextBellLabel, normalizeSchoolName, parseClockMinutes, type SchoolSettings } from './helpers';

const settingsSchema = z.object({
  schoolName: z.string().min(2).max(80).default('Établissement'),
  classesChannelId: z.string().nullable().optional(),
  bellChannelId: z.string().nullable().optional(),
  morningBell: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'heure HH:MM attendue').default('08:00'),
  enabled: z.boolean().default(false),
});

const command = {
  data: new SlashCommandBuilder()
    .setName('school-rp')
    .setDescription('Extension School RP : configuration squelette')
    .setDMPermission(false)
    .addSubcommand((s) =>
      s
        .setName('configurer')
        .setDescription('Configure l’établissement et les salons de l’extension')
        .addStringOption((o) => o.setName('nom').setDescription('Nom de l’établissement').setMaxLength(80))
        .addChannelOption((o) => o.setName('salon-cours').setDescription('Salon des cours et annonces scolaires'))
        .addChannelOption((o) => o.setName('salon-sonnerie').setDescription('Salon des sonneries'))
        .addStringOption((o) => o.setName('sonnerie').setDescription('Heure de la sonnerie du matin (HH:MM)').setMaxLength(5)),
    )
    .addSubcommand((s) => s.setName('statut').setDescription('Affiche la configuration de l’extension School RP')),

  async execute(interaction: ChatInputCommandInteraction, ctx: ModuleContext) {
    const guild = interaction.guild;
    if (!guild) {
      await interaction.reply({ content: 'Commande réservée à un serveur.', ephemeral: true });
      return;
    }
    const sub = interaction.options.getSubcommand();
    const settings = await ctx.getSettings<SchoolSettings>(guild.id);
    if (sub === 'statut') {
      const embed = new EmbedBuilder()
        .setColor(0x3498db)
        .setTitle('School RP — squelette')
        .addFields(
          { name: 'État', value: settings.enabled ? 'activé' : 'désactivé', inline: true },
          { name: 'Établissement', value: settings.schoolName || 'Établissement', inline: true },
          { name: 'Sonnerie du matin', value: formatClockMinutes(parseClockMinutes(settings.morningBell) ?? 480), inline: true },
          { name: 'Prochaine sonnerie', value: nextBellLabel(0, [settings.morningBell || '08:00']), inline: true },
        );
      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      await interaction.reply({ content: 'Il faut la permission « Gérer le serveur ».', ephemeral: true });
      return;
    }
    const patch: Record<string, unknown> = { enabled: true };
    const rawName = interaction.options.getString('nom');
    if (rawName !== null) {
      const normalized = normalizeSchoolName(rawName);
      if (!normalized.ok) {
        await interaction.reply({ content: normalized.message, ephemeral: true });
        return;
      }
      patch.schoolName = normalized.value;
    }
    const rawBell = interaction.options.getString('sonnerie');
    if (rawBell !== null) {
      if (parseClockMinutes(rawBell) === null) {
        await interaction.reply({ content: 'Heure invalide : utilise le format HH:MM.', ephemeral: true });
        return;
      }
      patch.morningBell = rawBell.trim();
    }
    const classes = interaction.options.getChannel('salon-cours');
    if (classes) {
      if (!('send' in classes) || typeof classes.send !== 'function') {
        await interaction.reply({ content: 'Le salon des cours doit être un salon textuel.', ephemeral: true });
        return;
      }
      patch.classesChannelId = classes.id;
    }
    const bell = interaction.options.getChannel('salon-sonnerie');
    if (bell) {
      if (!('send' in bell) || typeof bell.send !== 'function') {
        await interaction.reply({ content: 'Le salon des sonneries doit être un salon textuel.', ephemeral: true });
        return;
      }
      patch.bellChannelId = bell.id;
    }
    await ctx.setSettings(guild.id, patch);
    await interaction.reply({ content: 'Extension School RP configurée (squelette).', ephemeral: true });
  },
};

export default defineModule({
  id: 'school-rp',
  name: 'School RP (extension)',
  version: '0.1.0',
  premium: true,
  defaultEnabled: false,
  permissions: ['school-rp.config', 'school-rp.view'],
  settingsSchema,
  commands: [command],
});
