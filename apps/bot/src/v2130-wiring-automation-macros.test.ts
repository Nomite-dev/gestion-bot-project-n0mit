import { describe, expect, it } from 'vitest';
import { MessageFlags } from 'discord.js';
import type { Client } from 'discord.js';
import type { AutomationDefinition } from '@nomite/automations';
import {
  conditionalRulesFromDefinitions,
  createConditionalRulesRuntime,
  ruleFactsFromMessage,
} from './automation-rules-wiring';
import { bindAutomationEvents, createAutomationCenter } from './automation-center';
import {
  createStaffMacroRegistry,
  prepareStaffMacroReply,
  sendStaffMacroReply,
} from './staff-macros-wiring';

const NOW = 1798060000000;

const definition: AutomationDefinition = {
  id: 'pub',
  botId: 'discord',
  guildId: 'g1',
  name: 'Publicite',
  trigger: { type: 'message_create' },
  conditions: [{ field: 'content', operator: 'contains', value: 'fr.lol' }],
  actions: [{ id: 'a1', type: 'delete_message', config: {} }],
  cooldownMs: 60000,
};

describe('V2-130 cablage runtime automatisation et macros staff', () => {
  it('traduit les definitions message_create en regles conditionnelles evaluables', () => {
    const rules = conditionalRulesFromDefinitions([
      definition,
      { ...definition, id: 'join', name: 'Arrivee', trigger: { type: 'member_join' } },
      { ...definition, id: 'floue', name: 'Operateur non supporte', conditions: [{ field: 'content', operator: 'gt', value: 3 }] },
      { ...definition, id: 'inconnue', name: 'Champ inconnu', conditions: [{ field: 'meteo', operator: 'equals', value: 'pluie' }] },
      { ...definition, id: 'coupee', name: 'Coupee', enabled: false },
    ]);
    expect(rules.map((rule) => rule.id)).toEqual(['pub']);
    expect(rules[0]).toMatchObject({ cooldownSec: 60, match: 'all' });
    expect(rules[0]?.actions[0]?.kind).toBe('supprimer_message');
  });

  it('construit les faits depuis un message Discord sans exposer de secret', () => {
    const facts = ruleFactsFromMessage({
      content: 'achat FR.LOL',
      authorName: 'Neo',
      isBot: false,
      authorCreatedAt: NOW - 2 * 86400000,
      channelName: 'general',
      hasAttachment: false,
      memberRoles: ['membre', 'vip'],
      createdAt: NOW,
      now: NOW,
    });
    expect(facts).toMatchObject({ authorName: 'Neo', messageLength: 12, authorAgeDays: 2, hasAttachment: false, isBot: false, memberRoles: ['membre', 'vip'] });
  });

  it('branche les regles sur les evenements messageCreate du centre d automatisation', async () => {
    const engineDefinition: AutomationDefinition = {
      ...definition,
      id: 'pub-log',
      trigger: { type: 'message_create', contains: 'bonjour' },
      actions: [{ id: 'a1', type: 'log', config: {} }],
    };
    const center = createAutomationCenter({ botId: 'discord', definitions: () => [definition, engineDefinition] });
    expect(await center.rules.refresh()).toBe(2);
    const handlers: Record<string, (...args: never[]) => void> = {};
    let fakeClient: { on: (event: string, handler: (...args: never[]) => void) => unknown };
    fakeClient = { on: (event, handler) => { handlers[event] = handler; return fakeClient; } };
    bindAutomationEvents(fakeClient as unknown as Client, center.runtime, center.rules);
    handlers.messageCreate!({
      id: 'm1', guildId: 'g1', channelId: 'c1', content: 'bonjour achat fr.lol', createdTimestamp: NOW, webhookId: null,
      author: { id: 'u1', bot: false, username: 'Neo', createdTimestamp: NOW - 86400000 },
      channel: { name: 'general' }, attachments: { size: 0 },
      member: { roles: { cache: new Map([['r1', { id: 'r1' }]]) } },
    } as never);
    for (let i = 0; i < 100 && center.snapshot().status.executed === 0; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    const last = center.rules.lastPreview();
    expect(last?.result.dryRun).toBe(true);
    expect(last?.result.matched.map((rule) => rule.ruleId)).toEqual(expect.arrayContaining(['pub']));
    expect(center.snapshot().status.executed).toBeGreaterThanOrEqual(1);
    expect(center.snapshot().journal.length).toBeGreaterThanOrEqual(1);
  });

  it('envoie l apercu en V2 strict et retombe sur l embed si Discord refuse', async () => {
    const runtime = createConditionalRulesRuntime({ rules: () => conditionalRulesFromDefinitions([definition]), now: () => NOW });
    const preview = runtime.evaluate(ruleFactsFromMessage({ content: 'achat FR.LOL', authorName: 'Neo', createdAt: NOW, now: NOW }));
    expect((preview.spec.v2Text ?? '').length).toBeLessThanOrEqual(4000);
    const sent: Array<Record<string, unknown>> = [];
    let attempt = 0;
    const dispatch = await runtime.sendPreview(async (payload) => {
      sent.push(payload as unknown as Record<string, unknown>);
      attempt += 1;
      if (attempt === 1) throw Object.assign(new Error('refuse'), { code: 50035 });
      return { id: 'msg' };
    }, preview);
    expect(dispatch).toMatchObject({ mode: 'legacy', reason: 'refuse' });
    expect(sent[0]?.flags).toBe(MessageFlags.IsComponentsV2);
    expect(sent[0]?.content).toBeUndefined();
    expect(sent[0]?.embeds).toBeUndefined();
    expect(Array.isArray(sent[1]?.embeds)).toBe(true);
  });

  it('masque jetons et mentions de masse dans l apercu de regle', () => {
    const rules = conditionalRulesFromDefinitions([{ ...definition, name: 'Regle @everyone Bearer abcdefghijklmnop' }]);
    const runtime = createConditionalRulesRuntime({ rules: () => rules, now: () => NOW });
    const preview = runtime.evaluate(ruleFactsFromMessage({ content: 'achat FR.LOL', createdAt: NOW, now: NOW }));
    expect(preview.spec.v2Text).not.toContain('abcdefghijklmnop');
    expect(preview.spec.v2Text).not.toContain('@everyone');
  });

  it('amorce le registre de macros avec les macros d exemple et valide les ajouts', () => {
    const registry = createStaffMacroRegistry();
    expect(registry.list('g1').map((macro) => macro.id)).toEqual(['accuse-reception', 'attente-information', 'escalade', 'fermeture']);
    expect(registry.add('g1', { id: 'relance', name: 'Relance', category: 'support', body: 'Bonjour {{membre}}, relance pour {{sujet}}.' })).toEqual({ ok: true, errors: [] });
    expect(registry.add('g1', { id: 'relance', name: 'Doublon', category: 'support', body: 'Texte' }).errors).toContain('identifiant_deja_utilise');
    expect(registry.add('g1', { id: 'x', name: 'Court', category: 'support', body: 'Texte' }).errors).toContain('identifiant_invalide');
    expect(registry.remove('g1', 'relance')).toBe(true);
    expect(registry.remove('g1', 'accuse-reception')).toBe(false);
  });

  it('prepare et envoie une reponse macro echappee avec repli embed', async () => {
    const registry = createStaffMacroRegistry();
    const missing = prepareStaffMacroReply(registry, 'g1', 'accuse-reception', { membre: '@everyone', ticket: 'T-12', serveur: 'Nomite', staff: 'Ada' });
    expect(missing.ok).toBe(true);
    if (!missing.ok) return;
    expect(missing.preview.rendered.text).not.toContain('@everyone');
    expect(missing.preview.rendered.text).toContain('T-12');
    expect(prepareStaffMacroReply(registry, 'g1', 'inconnue', {})).toEqual({ ok: false, reason: 'macro_introuvable' });
    const sent: Array<Record<string, unknown>> = [];
    let attempt = 0;
    const { dispatch } = await sendStaffMacroReply(async (payload) => {
      sent.push(payload as unknown as Record<string, unknown>);
      attempt += 1;
      if (attempt === 1) throw Object.assign(new Error('refuse'), { code: 50035 });
      return { id: 'msg' };
    }, registry, 'g1', 'fermeture', { membre: 'Neo', ticket: 'T-9', raison: 'resolu' });
    expect(dispatch).toMatchObject({ mode: 'legacy', reason: 'refuse' });
    expect(sent[0]?.flags).toBe(MessageFlags.IsComponentsV2);
    expect(sent[0]?.embeds).toBeUndefined();
    expect(Array.isArray(sent[1]?.embeds)).toBe(true);
  });
});
