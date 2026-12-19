import { defineModule, type ModuleContext } from '@nomite/sdk';
import { EmbedBuilder, PermissionFlagsBits, SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import { z } from 'zod';
import { formatClockMinutes, nextBellLabel, normalizeSchoolName, parseClockMinutes, type SchoolSettings } from './helpers';
import { addCourse, coursesForDay, dayLabel, formatCourseLine, nextCourse, normalizeCourse, parseSchoolDay, planWeek, removeCourse, type Course, type SchoolDay } from './schedule';

const settingsSchema = z.object({
  schoolName: z.string().min(2).max(80).default('Établissement'),
  classesChannelId: z.string().nullable().optional(),
  bellChannelId: z.string().nullable().optional(),
  morningBell: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'heure HH:MM attendue').default('08:00'),
  enabled: z.boolean().default(false),
  courses: z.array(z.object({
    id: z.string(),
    name: z.string().min(2).max(80),
    day: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
    start: z.string(),
    end: z.string(),
    room: z.string().nullable().optional(),
    teacher: z.string().nullable().optional(),
  })).default([]),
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
    .addSubcommand((s) => s.setName('statut').setDescription('Affiche la configuration de l’extension School RP'))
    .addSubcommand((s) =>
      s
        .setName('cours-ajouter')
        .setDescription('Ajoute un cours à l’emploi du temps')
        .addStringOption((o) => o.setName('nom').setDescription('Nom du cours').setRequired(true).setMaxLength(80))
        .addStringOption((o) => o.setName('jour').setDescription('Jour de la semaine').setRequired(true).addChoices({ name: 'Lundi', value: 'lundi' }, { name: 'Mardi', value: 'mardi' }, { name: 'Mercredi', value: 'mercredi' }, { name: 'Jeudi', value: 'jeudi' }, { name: 'Vendredi', value: 'vendredi' }))
        .addStringOption((o) => o.setName('debut').setDescription('Heure de début (HH:MM)').setRequired(true).setMaxLength(5))
        .addStringOption((o) => o.setName('fin').setDescription('Heure de fin (HH:MM)').setRequired(true).setMaxLength(5))
        .addStringOption((o) => o.setName('salle').setDescription('Salle').setMaxLength(40))
        .addStringOption((o) => o.setName('professeur').setDescription('Professeur').setMaxLength(40)),
    )
    .addSubcommand((s) =>
      s
        .setName('cours-retirer')
        .setDescription('Retire un cours de l’emploi du temps')
        .addStringOption((o) => o.setName('identifiant').setDescription('Identifiant du cours').setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName('emploi-du-temps')
        .setDescription('Affiche l’emploi du temps de la semaine')
        .addStringOption((o) => o.setName('jour').setDescription('Filtrer sur un jour').addChoices({ name: 'Lundi', value: 'lundi' }, { name: 'Mardi', value: 'mardi' }, { name: 'Mercredi', value: 'mercredi' }, { name: 'Jeudi', value: 'jeudi' }, { name: 'Vendredi', value: 'vendredi' })),
    )
    .addSubcommand((s) => s.setName('prochain-cours').setDescription('Affiche le prochain cours planifié')),

  async execute(interaction: ChatInputCommandInteraction, ctx: ModuleContext) {
    const guild = interaction.guild;
    if (!guild) {
      await interaction.reply({ content: 'Commande réservée à un serveur.', ephemeral: true });
      return;
    }
    const sub = interaction.options.getSubcommand();
    const settings = await ctx.getSettings<SchoolSettings & { courses?: Course[] }>(guild.id);
    const courses = Array.isArray(settings.courses) ? settings.courses : [];
    if (sub === 'emploi-du-temps') {
      const requested = parseSchoolDay(interaction.options.getString('jour'));
      const groups = requested ? [{ day: requested, label: dayLabel(requested), courses: coursesForDay(courses, requested) }] : planWeek(courses);
      const embed = new EmbedBuilder().setColor(0x3498db).setTitle('School RP — emploi du temps');
      for (const group of groups) {
        embed.addFields({ name: group.label, value: group.courses.length ? group.courses.map(formatCourseLine).join('\n').slice(0, 1024) : 'Aucun cours' });
      }
      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }
    if (sub === 'prochain-cours') {
      const jsDay = new Date().getUTCDay();
      const today = (jsDay >= 1 && jsDay <= 5 ? jsDay : 1) as SchoolDay;
      const nowMinutes = Math.floor((Date.now() % 86_400_000) / 60_000);
      const next = nextCourse(courses, today, nowMinutes);
      const embed = new EmbedBuilder()
        .setColor(0x3498db)
        .setTitle('School RP — prochain cours')
        .setDescription(next ? dayLabel(next.day) + ' ' + formatCourseLine(next) : 'Aucun cours planifié.');
      await interaction.reply({ embeds: [embed], ephemeral: true });
      return;
    }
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
    if (sub === 'cours-ajouter') {
      const day = parseSchoolDay(interaction.options.getString('jour', true));
      if (!day) {
        await interaction.reply({ content: 'Jour invalide : choisis lundi à vendredi.', ephemeral: true });
        return;
      }
      const normalized = normalizeCourse({
        name: interaction.options.getString('nom', true),
        day,
        start: interaction.options.getString('debut', true),
        end: interaction.options.getString('fin', true),
        room: interaction.options.getString('salle'),
        teacher: interaction.options.getString('professeur'),
      });
      if (!normalized.ok) {
        await interaction.reply({ content: normalized.message, ephemeral: true });
        return;
      }
      const added = addCourse(courses, normalized.value);
      if (!added.ok) {
        await interaction.reply({ content: added.message, ephemeral: true });
        return;
      }
      await ctx.setSettings(guild.id, { courses: added.courses });
      await interaction.reply({ content: 'Cours ajouté : ' + dayLabel(day) + ' ' + formatCourseLine(normalized.value) + ' (' + normalized.value.id + ')', ephemeral: true });
      return;
    }
    if (sub === 'cours-retirer') {
      const id = interaction.options.getString('identifiant', true).trim();
      const next = removeCourse(courses, id);
      if (next.length === courses.length) {
        await interaction.reply({ content: 'Cours introuvable pour cet identifiant.', ephemeral: true });
        return;
      }
      await ctx.setSettings(guild.id, { courses: next });
      await interaction.reply({ content: 'Cours retiré de l’emploi du temps.', ephemeral: true });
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
  name: 'School RP v2 (extension)',
  version: '2.0.0',
  premium: true,
  defaultEnabled: false,
  permissions: ['school-rp.config', 'school-rp.view'],
  settingsSchema,
  commands: [command],
});
