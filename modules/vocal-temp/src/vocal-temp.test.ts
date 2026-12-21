import { describe, expect, it } from 'vitest';
import {
  canCreateVocalTemp,
  normalizeVocalTempTemplate,
  reconcileVocalTempStates,
  renderVocalTempName,
  shouldDeleteVocalTemp,
  updateVocalTempOccupancy,
  VOCAL_TEMP_DEFAULT_NAME,
  VOCAL_TEMP_EMPTY_GRACE_MS,
  VOCAL_TEMP_MAX_CHANNELS,
  VOCAL_TEMP_MAX_LIFETIME_MS,
  type VocalTempState,
} from './core';

const baseState = (channelId: string, overrides: Partial<VocalTempState> = {}): VocalTempState => ({
  channelId,
  hubId: 'hub',
  ownerId: 'owner-' + channelId,
  createdAt: 0,
  emptySince: null,
  ...overrides,
});

describe('V2-63 — salons vocaux temporaires', () => {
  it('normalise et rend le modèle de nom sans caractères de contrôle', () => {
    expect(normalizeVocalTempTemplate('')).toBe(VOCAL_TEMP_DEFAULT_NAME);
    expect(normalizeVocalTempTemplate('  Salon   de {user}\n')).toBe('Salon de {user}');
    expect(renderVocalTempName('Salon de {user}', 'Alice')).toBe('Salon de Alice');
    expect(renderVocalTempName('{user} — {user}', 'Bob')).toBe('Bob — Bob');
    expect(renderVocalTempName('', '')).toBe('Salon de Membre');
  });

  it('n’autorise la création que depuis le hub, par un humain, sans doublon', () => {
    const settings = { enabled: true, hubChannelId: 'hub', activeChannels: [] as VocalTempState[] };
    expect(canCreateVocalTemp({ settings, userId: 'u1', oldChannelId: null, newChannelId: 'hub' })).toEqual({ ok: true });
    expect(canCreateVocalTemp({ settings: { ...settings, enabled: false }, userId: 'u1', newChannelId: 'hub' })).toEqual({ ok: false, reason: 'disabled' });
    expect(canCreateVocalTemp({ settings, userId: 'u1', newChannelId: 'autre' })).toEqual({ ok: false, reason: 'not_hub' });
    expect(canCreateVocalTemp({ settings, userId: 'u1', isBot: true, newChannelId: 'hub' })).toEqual({ ok: false, reason: 'bot' });
    expect(canCreateVocalTemp({ settings, userId: 'u1', oldChannelId: 'hub', newChannelId: 'hub' })).toEqual({ ok: false, reason: 'already_in_hub' });
    const owned = { ...settings, activeChannels: [baseState('c1', { ownerId: 'u1' })] };
    expect(canCreateVocalTemp({ settings: owned, userId: 'u1', newChannelId: 'hub' })).toEqual({ ok: false, reason: 'already_owner' });
    const full = { ...settings, activeChannels: Array.from({ length: VOCAL_TEMP_MAX_CHANNELS }, (_, i) => baseState('c' + i)) };
    expect(canCreateVocalTemp({ settings: full, userId: 'u2', newChannelId: 'hub' })).toEqual({ ok: false, reason: 'limit' });
  });

  it('suit l’occupation : marque le vide, garde la date, puis efface au retour', () => {
    const state = baseState('c1', { createdAt: 1000 });
    const empty = updateVocalTempOccupancy(state, false, 5000);
    expect(empty.emptySince).toBe(5000);
    expect(updateVocalTempOccupancy(empty, false, 9000)).toBe(empty);
    const occupied = updateVocalTempOccupancy(empty, true, 10000);
    expect(occupied.emptySince).toBeNull();
    expect(updateVocalTempOccupancy(occupied, true, 11000)).toBe(occupied);
  });

  it('supprime un salon vide après le délai de grâce, ou à la durée maximale', () => {
    const empty = baseState('c1', { createdAt: 1000, emptySince: 5000 });
    expect(shouldDeleteVocalTemp(empty, { now: 5000 + VOCAL_TEMP_EMPTY_GRACE_MS - 1, occupied: false })).toBe(false);
    expect(shouldDeleteVocalTemp(empty, { now: 5000 + VOCAL_TEMP_EMPTY_GRACE_MS, occupied: false })).toBe(true);
    expect(shouldDeleteVocalTemp(empty, { now: 5000 + VOCAL_TEMP_EMPTY_GRACE_MS, occupied: true })).toBe(false);
    expect(shouldDeleteVocalTemp(empty, { now: 1, occupied: true, channelMissing: true })).toBe(true);
    expect(shouldDeleteVocalTemp(empty, { now: 1000 + VOCAL_TEMP_MAX_LIFETIME_MS, occupied: true })).toBe(true);
  });

  it('réconcilie les états : oublie les orphelins, supprime les vides expirés, garde les occupés', () => {
    const states = [
      baseState('orphan'),
      baseState('empty-old', { createdAt: 0, emptySince: 1000 }),
      baseState('occupied', { createdAt: 0, emptySince: 1000 }),
      baseState('empty-new', { createdAt: 0, emptySince: 59_000 }),
    ];
    const result = reconcileVocalTempStates(states, {
      liveChannelIds: new Set(['empty-old', 'occupied', 'empty-new']),
      occupiedById: new Map([['empty-old', false], ['occupied', true], ['empty-new', false]]),
      now: 1000 + VOCAL_TEMP_EMPTY_GRACE_MS,
    });
    expect(result.orphanIds).toEqual(['orphan']);
    expect(result.deleteIds).toEqual(['empty-old']);
    expect(result.keep.map((s) => s.channelId)).toEqual(['occupied', 'empty-new']);
    expect(result.keep.find((s) => s.channelId === 'occupied')!.emptySince).toBeNull();
  });

  it('borne la réserve d’états conservés à 50 salons', () => {
    const states = Array.from({ length: VOCAL_TEMP_MAX_CHANNELS + 5 }, (_, i) => baseState('c' + i, { createdAt: i }));
    const live = new Set(states.map((s) => s.channelId));
    const occupiedById = new Map(states.map((s) => [s.channelId, true]));
    const result = reconcileVocalTempStates(states, { liveChannelIds: live, occupiedById, now: 10 });
    expect(result.keep).toHaveLength(VOCAL_TEMP_MAX_CHANNELS);
    expect(result.keep[0]!.channelId).toBe('c5');
  });
});
