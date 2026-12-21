import { describe, expect, it } from 'vitest';
import { buildSetupWizard, isSetupStep, setupStepRubric, setupSteps } from './setup-wizard';
import { buildConfig, type ConfigState } from './config-ui';
import { customIdsOf } from './panel-kit';

const state: ConfigState = {
  prefix: '?', botName: 'Bot', plan: 'free', licence: 'NT-••••', licenceSince: '21/12/2026', automod: true,
  welcomeChannelId: '111111111111111111', welcomeText: 'Bienvenue {membre}', logChannelId: '222222222222222222', autoRoleId: '333333333333333333', ticketCategoryId: null,
  tickets: 0, giveaways: 0, levels: 0, modules: { accueil: true, logs: true }, automodRules: { invites: true, links: false, mentions: 4, words: ['spam'], exemptRoles: [] },
  antiraid: { enabled: false, joinsPerMinute: 8 }, logFlags: { messages: true, members: true, salons: false, moderation: true }, xp: { min: 5, max: 15 },
};

describe('V2-43 — assistant setup, journal unifié et diagnostic serveur', () => {
  it('construit un assistant guidé avec progression réelle et navigation par étape', () => {
    const steps = setupSteps(state);
    expect(steps.map((s) => s.id)).toEqual(['apercu', 'accueil', 'journal', 'moderation', 'tickets']);
    expect(steps.find((s) => s.id === 'accueil')?.done).toBe(true);
    expect(steps.find((s) => s.id === 'journal')?.done).toBe(true);
    expect(steps.find((s) => s.id === 'tickets')?.done).toBe(false);
    const payload = buildSetupWizard(state, 'journal');
    const ids = customIdsOf(payload.components);
    expect(ids).toContain('setup:step:accueil');
    expect(ids).toContain('setup:step:journal');
    expect(ids).toContain('setup:refresh');
    expect(ids).toContain('setup:open:config');
    const embed = payload.embeds[0]!.toJSON();
    expect((embed.fields ?? []).some((f: any) => String(f.value).includes('4 / 5 étapes complètes'))).toBe(true);
    expect(String(embed.title)).toContain('Assistant de configuration');
    expect(isSetupStep('journal')).toBe(true);
    expect(isSetupStep('inconnu')).toBe(false);
    expect(setupStepRubric('tickets')).toBe('tickets');
  });

  it('expose le panneau journal unifié avec sélecteur de salon, 4 toggles et test', () => {
    const payload = buildConfig(state, 'logs');
    const ids = customIdsOf(payload.components);
    expect(ids).toEqual(['cfg:rubric', 'cfg:ch:log', 'cfg:lg:members', 'cfg:lg:messages', 'cfg:lg:salons', 'cfg:lg:moderation', 'cfg:btn:log-test']);
    const embed = payload.embeds[0]!.toJSON();
    expect(String(embed.description)).toContain('Salon de journal');
  });
});
