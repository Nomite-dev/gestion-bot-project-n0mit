import { describe, expect, it } from 'vitest';
import { activeFlagsFromSettings, formatLogGuide } from './log-guide';

describe('aides logs — configuration active', () => {
  it('affiche le salon actif et les interrupteurs actifs', () => {
    const out = formatLogGuide({ logChannelId: '222222222222222222', flags: { messages: true, members: false, moderation: true } });
    expect(out.description).toContain('<#222222222222222222>');
    expect(out.description).not.toContain('111111111111111111');
    expect(out.description).toContain('messages');
    expect(out.description).toContain('modération');
    expect(out.description).not.toContain('membres');
  });
  it('indique clairement l’absence de salon configuré', () => {
    const out = formatLogGuide({ logChannelId: null, flags: null });
    expect(out.description).toContain('non configuré');
    expect(out.description).toContain('/logs configurer');
    expect(out.description).toContain('valeurs par défaut');
  });
  it('traite un identifiant vide comme non configuré', () => {
    const out = formatLogGuide({ logChannelId: '   ', flags: { messages: false } });
    expect(out.description).not.toContain('<#');
    expect(out.description).toContain('aucune active');
  });
  it('accepte des réglages absents ou corrompus sans inventer de salon', () => {
    expect(activeFlagsFromSettings(null)).toBeNull();
    expect(activeFlagsFromSettings(['messages'])).toBeNull();
    expect(activeFlagsFromSettings({ messages: true })).toEqual({ messages: true });
  });
});
