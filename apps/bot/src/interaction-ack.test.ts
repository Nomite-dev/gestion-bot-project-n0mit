import { describe, expect, it } from 'vitest';
import { ackReplyThenEdit, ackUpdateThenEdit } from './interaction-ack';

describe('V2-27 — acquittement immédiat des interactions aide', () => {
  it('appelle deferUpdate avant de construire puis editReply', async () => {
    const calls: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const interaction = {
      deferUpdate: async () => { calls.push('deferUpdate'); await gate; },
      editReply: async (payload: any) => { calls.push('editReply'); return payload; },
    };
    const pending = ackUpdateThenEdit(interaction, async () => {
      calls.push('build');
      return { embeds: [] };
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toEqual(['deferUpdate']);
    release();
    await pending;
    expect(calls).toEqual(['deferUpdate', 'build', 'editReply']);
  });

  it('appelle deferReply avec les options avant le calcul et edite la reponse', async () => {
    const calls: string[] = [];
    const interaction = {
      deferUpdate: async () => {},
      deferReply: async (options: any) => { calls.push('deferReply:' + JSON.stringify(options)); },
      editReply: async (payload: any) => { calls.push('editReply'); return payload; },
    };
    const out = await ackReplyThenEdit(interaction, { ephemeral: true }, async () => {
      calls.push('build');
      return { embeds: [] };
    });
    expect(out).toEqual({ embeds: [] });
    expect(calls).toEqual(['deferReply:{"ephemeral":true}', 'build', 'editReply']);
  });

  it('ne laisse pas une erreur de calcul bloquer l interaction deja acquittee', async () => {
    const calls: string[] = [];
    const interaction = {
      deferUpdate: async () => { calls.push('deferUpdate'); },
      editReply: async () => { calls.push('editReply'); },
    };
    const out = await ackUpdateThenEdit(interaction, async () => { throw new Error('boom'); });
    expect(out).toBeNull();
    expect(calls).toEqual(['deferUpdate']);
  });
});
