import { defineModule, type ModuleContext } from '@nomite/core';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  ModalBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ChatInputCommandInteraction,
} from 'discord.js';
import { addField, canSend, emptyDraft, parseColor, setText, summary, type EmbedDraft, type TextKey } from './draft';
import { guardEmbed } from '../../../packages/experience/src/embed-guardrails';

const TTL_MS = 15 * 60_000;

function buildEmbed(d: EmbedDraft, placeholder = false): EmbedBuilder {
  const safe = guardEmbed({
    title: d.title,
    description: d.description,
    color: d.color,
    author: d.author,
    footer: d.footer,
    fields: d.fields,
  }).embed;
  const e = new EmbedBuilder().setColor(safe.color ?? 0x2f62f0);
  if (safe.title) e.setTitle(safe.title);
  if (safe.description) e.setDescription(safe.description);
  if (safe.author) e.setAuthor({ name: safe.author });
  if (safe.footer) e.setFooter({ text: safe.footer });
  if (d.image) e.setImage(d.image);
  if (d.thumbnail) e.setThumbnail(d.thumbnail);
  if (safe.fields.length) e.addFields(safe.fields.map((f) => ({ name: f.name, value: f.value, inline: f.inline })));
  if (placeholder && !safe.title && !safe.description && !safe.fields.length) {
    e.setDescription('Aperçu vide. Utilise les boutons ci-dessous : Titre, Description, Couleur, Auteur, Image, Miniature, Pied de page, Ajouter un champ.');
  }
  return e;
}

function button(id: string, label: string, style: ButtonStyle = ButtonStyle.Secondary): ButtonBuilder {
  return new ButtonBuilder().setCustomId('es:' + id).setLabel(label).setStyle(style);
}

function panel(d: EmbedDraft) {
  const rows = [
    new ActionRowBuilder<ButtonBuilder>().addComponents(button('title', 'Titre'), button('description', 'Description'), button('color', 'Couleur'), button('author', 'Auteur')),
    new ActionRowBuilder<ButtonBuilder>().addComponents(button('image', 'Image'), button('thumbnail', 'Miniature'), button('footer', 'Pied de page'), button('field', 'Ajouter un champ')),
    new ActionRowBuilder<ButtonBuilder>().addComponents(button('send', 'Envoyer ici', ButtonStyle.Success), button('reset', 'Réinitialiser', ButtonStyle.Danger), button('close', 'Fermer')),
  ];
  return { embeds: [buildEmbed(d, true)], components: rows };
}

interface Prompt {
  title: string;
  label: string;
  paragraph?: boolean;
  max: number;
  current: string;
}

const PROMPTS: Record<TextKey | 'color', Prompt> = {
  title: { title: 'Titre de l embed', label: 'Titre', max: 256, current: '' },
  description: { title: 'Description de l embed', label: 'Texte (le vide efface)', paragraph: true, max: 4000, current: '' },
  author: { title: 'Auteur', label: 'Nom affiché en haut', max: 256, current: '' },
  footer: { title: 'Pied de page', label: 'Texte du pied de page', max: 2048, current: '' },
  image: { title: 'Image', label: 'Lien direct de l image (https://...)', max: 1024, current: '' },
  thumbnail: { title: 'Miniature', label: 'Lien de la miniature (https://...)', max: 1024, current: '' },
  color: { title: 'Couleur', label: 'Nom (rouge, bleu...) ou code #ff8800', max: 20, current: '' },
};

function promptModal(key: TextKey | 'color', current: string): ModalBuilder {
  const p = PROMPTS[key];
  const input = new TextInputBuilder()
    .setCustomId('val')
    .setLabel(p.label)
    .setStyle(p.paragraph ? TextInputStyle.Paragraph : TextInputStyle.Short)
    .setRequired(false)
    .setMaxLength(p.max)
    .setValue(current.slice(0, p.max));
  return new ModalBuilder()
    .setCustomId('es-modal:' + key)
    .setTitle(p.title)
    .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(input));
}

function fieldModal(): ModalBuilder {
  const name = new TextInputBuilder().setCustomId('name').setLabel('Titre du champ').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(256);
  const value = new TextInputBuilder().setCustomId('value').setLabel('Contenu du champ').setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(1024);
  return new ModalBuilder()
    .setCustomId('es-modal:field')
    .setTitle('Ajouter un champ')
    .addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(name), new ActionRowBuilder<TextInputBuilder>().addComponents(value));
}

const command = {
  data: new SlashCommandBuilder()
    .setName('embed-studio')
    .setDescription('Créateur d embed interactif : aperçu en direct, puis envoi dans ce salon')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .setDMPermission(false),

  async execute(interaction: ChatInputCommandInteraction, ctx: ModuleContext) {
    if (!interaction.guild || !interaction.memberPermissions?.has(PermissionFlagsBits.ManageMessages)) {
      await interaction.reply({ content: 'Il faut la permission « Gérer les messages » et être sur un serveur.', ephemeral: true });
      return;
    }

    let draft = emptyDraft();
    await interaction.reply({ ...panel(draft), ephemeral: true });
    const message = await interaction.fetchReply();
    const collector = message.createMessageComponentCollector({ time: TTL_MS });

    collector.on('collect', async (i) => {
      try {
        if (i.user.id !== interaction.user.id) {
          await i.reply({ content: 'Ce studio appartient à ' + interaction.user.username + '.', ephemeral: true }).catch(() => {});
          return;
        }
        const action = i.customId.replace('es:', '');
        if (action === 'close') {
          collector.stop('closed');
          await i.update({ embeds: [buildEmbed(draft)], components: [] }).catch(() => {});
          return;
        }
        if (action === 'reset') {
          draft = emptyDraft();
          await i.update(panel(draft));
          return;
        }
        if (action === 'send') {
          if (!canSend(draft)) {
            await i.reply({ content: 'Rien à envoyer : ajoute au moins un titre, un texte ou un champ.', ephemeral: true });
            return;
          }
          const channel = interaction.channel;
          if (!channel || !channel.isTextBased() || !('send' in channel)) {
            await i.reply({ content: 'Salon introuvable.', ephemeral: true });
            return;
          }
          const sent = await channel.send({ embeds: [buildEmbed(draft)] }).catch(() => null);
          await i.reply({ content: sent ? 'Embed envoyé dans <#' + interaction.channelId + '> (' + summary(draft) + ').' : 'Envoi impossible : le bot n’a pas accès au salon.', ephemeral: true });
          return;
        }

        if (action === 'field') {
          await i.showModal(fieldModal());
          const sub = await i.awaitModalSubmit({ time: 180_000, filter: (m) => m.customId === 'es-modal:field' && m.user.id === interaction.user.id }).catch(() => null);
          if (!sub) return;
          const next = addField(draft, sub.fields.getTextInputValue('name'), sub.fields.getTextInputValue('value'));
          if (!next) {
            await sub.reply({ content: 'Champ refusé : 25 champs maximum, nom et contenu obligatoires.', ephemeral: true }).catch(() => {});
            return;
          }
          draft = next;
          await sub.deferUpdate().catch(() => {});
          await interaction.editReply(panel(draft));
          return;
        }

        const key = action as TextKey | 'color';
        if (!(key in PROMPTS)) return;
        const current = key === 'color' ? (draft.color === null ? '' : '#' + draft.color.toString(16).padStart(6, '0')) : draft[key];
        await i.showModal(promptModal(key, current));
        const sub = await i.awaitModalSubmit({ time: 180_000, filter: (m) => m.customId === 'es-modal:' + key && m.user.id === interaction.user.id }).catch(() => null);
        if (!sub) return;
        const raw = sub.fields.getTextInputValue('val');

        if (key === 'color') {
          if (!raw.trim()) draft = { ...draft, color: null };
          else {
            const parsed = parseColor(raw);
            if (parsed === null) {
              await sub.reply({ content: 'Couleur non reconnue. Exemples : rouge, bleu, #ff8800.', ephemeral: true }).catch(() => {});
              return;
            }
            draft = { ...draft, color: parsed };
          }
        } else if ((key === 'image' || key === 'thumbnail') && raw.trim() && !/^https?:\/\//i.test(raw.trim())) {
          await sub.reply({ content: 'Le lien doit commencer par http:// ou https://.', ephemeral: true }).catch(() => {});
          return;
        } else {
          draft = setText(draft, key, raw);
        }
        await sub.deferUpdate().catch(() => {});
          await interaction.editReply(panel(draft));
      } catch (err) {
        ctx.logger.warn('Studio embed : action impossible', { error: String(err) });
      }
    });

    collector.on('end', () => {
      void interaction.editReply({ components: [] }).catch(() => {});
    });
  },
};

export * from './key-returns';

export default defineModule({
  id: 'embed-studio',
  name: 'Studio embed',
  version: '1.0.0',
  defaultEnabled: true,
  permissions: ['embed.manage'],
  commands: [command],
});
