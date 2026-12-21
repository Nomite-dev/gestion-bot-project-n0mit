import { defineModule, type ModuleContext } from '@nomite/core';
import { randomBytes } from 'node:crypto';
import { SlashCommandBuilder, type ChatInputCommandInteraction } from 'discord.js';
import { z } from 'zod';
import {
  cancelReminder,
  createReminder,
  nextReminderDelay,
  parseReminderDuration,
  planReminderTick,
  REMINDER_MAX_PER_GUILD,
  REMINDER_MAX_PER_USER,
  REMINDER_MAX_TEXT_LENGTH,
  sanitizeReminderText,
  type Reminder,
} from './core';

const reminderSchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
  channelId: z.string().min(1),
  text: z.string().min(1).max(REMINDER_MAX_TEXT_LENGTH),
  dueAt: z.number().int(),
  createdAt: z.number().int(),
});

const settingsSchema = z.object({
  reminders: z.array(reminderSchema).max(REMINDER_MAX_PER_GUILD).default([]),
});
type Settings = z.infer<typeof settingsSchema>;

const timers = new Map<string, ReturnType<typeof setTimeout>>();
const timerKey = (ctx: ModuleContext, guildId: string) => ctx.botId + ':' + guildId;
const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

function clearGuildTimer(ctx: ModuleContext, guildId: string): void {
  const key = timerKey(ctx, guildId);
  const timer = timers.get(key);
  if (timer) {
    clearTimeout(timer);
    timers.delete(key);
  }
}

/** Une seule minuterie par serveur, réarmée vers le prochain rappel sans boucle courte. */
function scheduleGuild(ctx: ModuleContext, guildId: string, reminders: readonly Reminder[]): void {
  clearGuildTimer(ctx, guildId);
  const delay = nextReminderDelay(reminders, Date.now());
  if (delay === null) return;
  const key = timerKey(ctx, guildId);
  const timer = setTimeout(() => {
    timers.delete(key);
    void deliverDue(ctx, guildId).catch((err) => ctx.logger.warn('Rappels : livraison impossible', { guildId, error: errorText(err) }));
  }, Math.max(1000, delay));
  timer.unref?.();
  timers.set(key, timer);
}

async function deliverDue(ctx: ModuleContext, guildId: string): Promise<void> {
  const settings = await ctx.getSettings<Settings>(guildId);
  const plan = planReminderTick(settings.reminders, Date.now());
  if (!plan.due.length) {
    scheduleGuild(ctx, guildId, plan.remaining);
    return;
  }
  for (const reminder of plan.due) {
    try {
      const channel = await ctx.client.channels.fetch(reminder.channelId).catch(() => null);
      if (!channel || !channel.isTextBased() || !('send' in channel)) {
        ctx.logger.warn('Rappels : salon introuvable ou non textuel, rappel retiré', { guildId, reminderId: reminder.id });
        continue;
      }
      const sendable = channel as unknown as { send: (payload: { content: string; allowedMentions: { users: string[] } }) => Promise<unknown> };
      await sendable.send({
        content: '<@' + reminder.userId + '> ⏰ ' + reminder.text,
        allowedMentions: { users: [reminder.userId] },
      });
    } catch (err) {
      ctx.logger.warn('Rappels : envoi en échec, rappel retiré pour éviter une boucle', { guildId, reminderId: reminder.id, error: errorText(err) });
    }
  }
  await ctx.setSettings(guildId, { reminders: plan.remaining });
  scheduleGuild(ctx, guildId, plan.remaining);
}

async function recoverGuilds(ctx: ModuleContext): Promise<void> {
  for (const guild of ctx.client.guilds.cache.values()) {
    try {
      const settings = await ctx.getSettings<Settings>(guild.id);
      if (settings.reminders.length) scheduleGuild(ctx, guild.id, settings.reminders);
    } catch (err) {
      ctx.logger.warn('Rappels : reprise impossible pour ce serveur', { guildId: guild.id, error: errorText(err) });
    }
  }
}

function formatTimestamp(ms: number): string {
  return '<t:' + Math.floor(ms / 1000) + ':f>';
}

const command = {
  data: new SlashCommandBuilder()
    .setName('rappel')
    .setDescription('Rappels personnels bornés : créer, lister ou annuler')
    .setDMPermission(false)
    .addStringOption((o) =>
      o
        .setName('action')
        .setDescription('Créer, lister ou annuler un rappel')
        .setRequired(true)
        .addChoices({ name: 'Créer', value: 'creer' }, { name: 'Lister', value: 'lister' }, { name: 'Annuler', value: 'annuler' }),
    )
    .addStringOption((o) => o.setName('duree').setDescription('Durée : 30m, 2h, 3j (combinaisons comme 1h30m, max 7j)').setMaxLength(20))
    .addStringOption((o) => o.setName('texte').setDescription('Texte du rappel (max ' + REMINDER_MAX_TEXT_LENGTH + ' caractères)').setMaxLength(REMINDER_MAX_TEXT_LENGTH))
    .addStringOption((o) => o.setName('identifiant').setDescription('Identifiant court du rappel à annuler')),

  async execute(interaction: ChatInputCommandInteraction, ctx: ModuleContext) {
    const guild = interaction.guild;
    if (!guild) {
      await interaction.reply({ content: 'Rappels disponibles uniquement sur un serveur.', ephemeral: true });
      return;
    }
    const settings = await ctx.getSettings<Settings>(guild.id);
    const action = interaction.options.getString('action') ?? 'lister';

    if (action === 'creer') {
      const duration = parseReminderDuration(interaction.options.getString('duree'));
      if (duration === null) {
        await interaction.reply({
          content: 'Durée invalide : utilise par exemple 30m, 2h ou 3j (minimum 30 secondes, maximum 7 jours).',
          ephemeral: true,
        });
        return;
      }
      const text = sanitizeReminderText(interaction.options.getString('texte'));
      if (!text) {
        await interaction.reply({ content: 'Indique un texte de rappel non vide (maximum ' + REMINDER_MAX_TEXT_LENGTH + ' caractères).', ephemeral: true });
        return;
      }
      const now = Date.now();
      const id = randomBytes(3).toString('hex').toUpperCase();
      const created = createReminder(settings.reminders, {
        id,
        userId: interaction.user.id,
        channelId: interaction.channelId,
        text,
        dueAt: now + duration,
        createdAt: now,
      });
      if (!created.ok) {
        const reason =
          created.reason === 'limit'
            ? 'Limite de ' + REMINDER_MAX_PER_GUILD + ' rappels actifs atteinte sur ce serveur.'
            : created.reason === 'user-limit'
              ? 'Tu as déjà ' + REMINDER_MAX_PER_USER + ' rappels actifs (maximum par membre).'
              : created.reason === 'duration'
                ? 'Durée hors bornes : minimum 30 secondes, maximum 7 jours.'
                : 'Rappel invalide : vérifie le texte et la durée.';
        await interaction.reply({ content: reason, ephemeral: true });
        return;
      }
      await ctx.setSettings(guild.id, { reminders: created.reminders });
      scheduleGuild(ctx, guild.id, created.reminders);
      ctx.logger.info('Rappel créé', { guildId: guild.id, reminderId: id, userId: interaction.user.id, dueAt: now + duration });
      await interaction.reply({
        content: 'Rappel **' + id + '** programmé pour ' + formatTimestamp(now + duration) + ' dans ce salon.',
        ephemeral: true,
      });
      return;
    }

    if (action === 'annuler') {
      const id = interaction.options.getString('identifiant') ?? '';
      const cancelled = cancelReminder(settings.reminders, id, interaction.user.id);
      if (!cancelled.removed) {
        await interaction.reply({ content: 'Aucun rappel actif avec cet identifiant pour toi.', ephemeral: true });
        return;
      }
      await ctx.setSettings(guild.id, { reminders: cancelled.reminders });
      scheduleGuild(ctx, guild.id, cancelled.reminders);
      await interaction.reply({ content: 'Rappel **' + id.trim().toUpperCase() + '** annulé.', ephemeral: true });
      return;
    }

    const mine = settings.reminders.filter((reminder) => reminder.userId === interaction.user.id).slice(0, REMINDER_MAX_PER_USER);
    if (!mine.length) {
      await interaction.reply({
        content: 'Aucun rappel actif. Utilise /outils-dates rappel avec action=creer, duree=2h et texte=…',
        ephemeral: true,
      });
      return;
    }
    const lines = mine.map((reminder) => '• **' + reminder.id + '** — ' + formatTimestamp(reminder.dueAt) + ' — ' + reminder.text);
    await interaction.reply({ content: 'Tes rappels actifs :\n' + lines.join('\n'), ephemeral: true });
  },
};

export default defineModule({
  id: 'rappels',
  name: 'Rappels bornés',
  version: '1.0.0',
  defaultEnabled: true,
  settingsSchema,
  permissions: ['outils.rappels'],
  commands: [command],
  events: [],
  setup(ctx) {
    const start = () => {
      void recoverGuilds(ctx).catch((err) => ctx.logger.warn('Rappels : reprise initiale impossible', { error: errorText(err) }));
    };
    if (ctx.client.isReady()) start();
    else ctx.client.once('ready', start);
  },
});
