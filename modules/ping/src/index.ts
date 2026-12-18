import { defineModule } from '@nomite/core';
import { SlashCommandBuilder } from 'discord.js';
import { z } from 'zod';

export default defineModule({
  id: 'ping',
  name: 'Ping',
  version: '1.0.0',
  settingsSchema: z.object({ ephemeral: z.boolean().default(false) }),
  commands: [
    {
      data: new SlashCommandBuilder().setName('ping').setDescription('Vérifie que le bot répond'),
      async execute(interaction, ctx) {
        const { ephemeral } = await ctx.getSettings<{ ephemeral: boolean }>(interaction.guildId!);
        await interaction.reply({
          content: `Pong ! Latence : ${Math.round(ctx.client.ws.ping)} ms`,
          ephemeral,
        });
      },
    },
  ],
});
