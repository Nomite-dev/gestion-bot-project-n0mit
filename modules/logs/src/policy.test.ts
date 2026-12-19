import { describe, expect, it } from 'vitest';
import { decideLog, isIgnoredChannel, pickAuditEntry, timeoutChange } from './policy';
import type { LogGate } from './types';

const gate = (over: Partial<LogGate> = {}): LogGate => ({
  on: true,
  flags: { messages: true, members: true, salons: true, moderation: true },
  logChannelId: '100',
  ...over,
});

describe('isIgnoredChannel', () => {
  it('repère un salon ignoré parmi avant/après', () => {
    expect(isIgnoredChannel(['1', '2'], ['2', '3'])).toBe(true);
    expect(isIgnoredChannel([null, '1'], ['2', '3'])).toBe(false);
  });
  it('ignore les valeurs vides et une liste d’exclusion vide', () => {
    expect(isIgnoredChannel([null, undefined, ''], [''])).toBe(false);
    expect(isIgnoredChannel(['1'], [])).toBe(false);
  });
});

describe('decideLog', () => {
  it('autorise un envoi quand tout est actif et configuré', () => {
    expect(decideLog(gate(), 'moderation')).toEqual({ log: true, channelId: '100' });
  });
  it('refuse si le module journal est coupé', () => {
    expect(decideLog(gate({ on: false }), 'members')).toEqual({ log: false, reason: 'module-disabled' });
  });
  it('refuse si la catégorie est désactivée', () => {
    const g = gate({ flags: { messages: false, members: true, salons: true, moderation: true } });
    expect(decideLog(g, 'messages')).toEqual({ log: false, reason: 'category-disabled' });
  });
  it('refuse sans salon de journal ou avec un identifiant blanc', () => {
    expect(decideLog(gate({ logChannelId: null }), 'salons')).toEqual({ log: false, reason: 'no-log-channel' });
    expect(decideLog(gate({ logChannelId: '   ' }), 'salons')).toEqual({ log: false, reason: 'no-log-channel' });
  });
  it('refuse un événement touchant un salon ignoré', () => {
    expect(decideLog(gate(), 'members', { channels: ['1', '2'], ignoredChannels: ['2'] })).toEqual({ log: false, reason: 'ignored-channel' });
  });
  it('applique l’ordre de priorité module puis catégorie puis exclusion', () => {
    const g = gate({ on: false, flags: { messages: false, members: false, salons: false, moderation: false }, logChannelId: null });
    expect(decideLog(g, 'messages', { channels: ['2'], ignoredChannels: ['2'] })).toEqual({ log: false, reason: 'module-disabled' });
  });
});

describe('timeoutChange', () => {
  const now = 1_700_000_000_000;
  const future = now + 600_000;
  it('signale une exclusion qui commence', () => {
    expect(timeoutChange(null, future, now)).toContain('Exclu temporairement');
  });
  it('signale une levée', () => {
    expect(timeoutChange(future, null, now)).toBe('Exclusion temporaire levée');
  });
  it('signale une prolongation et une réduction', () => {
    expect(timeoutChange(future, future + 60_000, now)).toContain('prolongée');
    expect(timeoutChange(future, future - 60_000, now)).toContain('raccourcie');
  });
  it('ne signale rien si l’échéance est identique ou déjà expirée', () => {
    expect(timeoutChange(future, future, now)).toBeNull();
    expect(timeoutChange(now - 1, now - 2, now)).toBeNull();
    expect(timeoutChange(null, now, now)).toBeNull();
  });
});

describe('pickAuditEntry', () => {
  const now = 10_000;
  const e = (over: Record<string, unknown> = {}) => ({ targetId: 'u1', createdTimestamp: now - 1000, executorId: 'mod', reason: 'spam', ...over });
  it('retient l’entrée de la bonne cible avec un auteur', () => {
    expect(pickAuditEntry([e()], 'u1', now)?.executorId).toBe('mod');
  });
  it('choisit la plus récente parmi plusieurs entrées', () => {
    const old = e({ createdTimestamp: now - 5000, executorId: 'old' });
    const recent = e({ createdTimestamp: now - 100, executorId: 'new' });
    expect(pickAuditEntry([old, recent], 'u1', now)?.executorId).toBe('new');
  });
  it('ignore une autre cible, un auteur absent et une entrée trop ancienne', () => {
    expect(pickAuditEntry([e({ targetId: 'u2' })], 'u1', now)).toBeNull();
    expect(pickAuditEntry([e({ executorId: null })], 'u1', now)).toBeNull();
    expect(pickAuditEntry([e({ createdTimestamp: now - 10_001 })], 'u1', now)).toBeNull();
  });
  it('accepte exactement la borne de fenêtre et gère une liste vide', () => {
    expect(pickAuditEntry([e({ createdTimestamp: now - 10_000 })], 'u1', now)).not.toBeNull();
    expect(pickAuditEntry([], 'u1', now)).toBeNull();
  });
});
