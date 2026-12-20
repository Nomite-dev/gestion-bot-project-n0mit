import { describe, expect, it, vi } from 'vitest';
import { REGISTRY } from './commands';
import { buildHelp } from './help';
import { ackHelpSelectThenEdit, isHelpSelectInteraction, isHelpSelectId } from './help-interactions';
import {
  isPartnerChannelSelectInteraction,
  isPartnerStringSelectInteraction,
} from './partners-interactions';

const stringInteraction = (customId: string, value = 'Outils') => ({
  customId,
  values: [value],
  isStringSelectMenu: () => true,
  isChannelSelectMenu: () => false,
});

const channelInteraction = (customId: string) => ({
  customId,
  values: ['123456789012345678'],
  isStringSelectMenu: () => false,
  isChannelSelectMenu: () => true,
});

describe('V2-33 — catégories ?help et séparation des menus', () => {
  it('accepte uniquement les StringSelectMenu aide:cat et aide:sub', () => {
    expect(isHelpSelectId('aide:cat')).toBe(true);
    expect(isHelpSelectId('aide:sub')).toBe(true);
    expect(isHelpSelectId('partenariat:mention')).toBe(false);
    expect(isHelpSelectInteraction(stringInteraction('aide:cat'))).toBe(true);
    expect(isHelpSelectInteraction(stringInteraction('aide:sub'))).toBe(true);
    expect(isHelpSelectInteraction(channelInteraction('aide:cat'))).toBe(false);
    expect(isHelpSelectInteraction(stringInteraction('partenariat:mention'))).toBe(false);
  });

  it('sépare explicitement ChannelSelectMenu partenariats et StringSelectMenu mention', () => {
    const annonces = channelInteraction('partenariat:salon:annonces');
    const mention = stringInteraction('partenariat:mention', 'none');
    expect(isPartnerChannelSelectInteraction(annonces)).toBe(true);
    expect(isPartnerStringSelectInteraction(annonces)).toBe(false);
    expect(isPartnerStringSelectInteraction(mention)).toBe(true);
    expect(isPartnerChannelSelectInteraction(mention)).toBe(false);
    expect(isHelpSelectInteraction(mention)).toBe(false);
  });

  it('acquitte immédiatement le clic de catégorie puis édite le panneau', async () => {
    const calls: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const interaction = {
      deferUpdate: async () => { calls.push('deferUpdate'); await gate; },
      editReply: async (payload: any) => { calls.push('editReply'); return payload; },
      followUp: async () => { calls.push('followUp'); },
    };
    const pending = ackHelpSelectThenEdit(interaction, async () => {
      calls.push('build');
      return { embeds: [{ title: 'Outils' }] };
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toEqual(['deferUpdate']);
    release();
    const result = await pending;
    expect(result).toEqual({ embeds: [{ title: 'Outils' }] });
    expect(calls).toEqual(['deferUpdate', 'build', 'editReply']);
  });

  it('ouvre une rubrique réelle du registre après sélection', async () => {
    const commands = REGISTRY.all();
    const ctx = {
      prefix: '?',
      plan: 'premium',
      licence: 'ACTIVE',
      member: null,
      enabledCategories: new Set(commands.map((command) => command.category)),
    };
    const payload = buildHelp(ctx, 'Outils');
    const title = String(payload.embeds[0]!.toJSON().title);
    expect(title).toContain('Outils');
  });

  it('signale une erreur éphémère bornée sans rejeter la promesse', async () => {
    const followUps: any[] = [];
    const interaction = {
      deferUpdate: async () => undefined,
      editReply: vi.fn(async () => undefined),
      followUp: async (payload: any) => { followUps.push(payload); },
    };
    const result = await ackHelpSelectThenEdit(interaction, async () => { throw new Error('boom'); });
    expect(result).toBeNull();
    expect(interaction.editReply).not.toHaveBeenCalled();
    expect(followUps[0]).toMatchObject({ ephemeral: true });
  });
});
