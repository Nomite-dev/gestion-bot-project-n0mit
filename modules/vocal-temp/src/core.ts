/** Socle pur des salons vocaux temporaires : création depuis un hub et garde-fou d'état. */
export const VOCAL_TEMP_MAX_CHANNELS = 50;
export const VOCAL_TEMP_DEFAULT_NAME = 'Salon de {user}';
export const VOCAL_TEMP_EMPTY_GRACE_MS = 60_000;
export const VOCAL_TEMP_MAX_LIFETIME_MS = 12 * 60 * 60 * 1000;

export interface VocalTempState {
  channelId: string;
  hubId: string;
  ownerId: string;
  createdAt: number;
  emptySince: number | null;
}

export interface VocalTempSettingsLike {
  enabled: boolean;
  hubChannelId?: string | null;
  activeChannels: readonly VocalTempState[];
}

export function normalizeVocalTempTemplate(value: unknown): string {
  const clean = String(value ?? '')
    .replace(/[\r\n\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return (clean || VOCAL_TEMP_DEFAULT_NAME).slice(0, 80);
}

export function renderVocalTempName(template: unknown, displayName: unknown): string {
  const name = String(displayName ?? '').replace(/[\r\n\u0000-\u001f]/g, ' ').trim() || 'Membre';
  const rendered = normalizeVocalTempTemplate(template).replaceAll('{user}', name).slice(0, 100).trim();
  return rendered || 'Salon temporaire';
}

export type VocalTempJoinRefusal = 'disabled' | 'not_hub' | 'already_in_hub' | 'bot' | 'already_owner' | 'limit';

export function canCreateVocalTemp(input: {
  settings: VocalTempSettingsLike;
  userId: string;
  isBot?: boolean;
  oldChannelId?: string | null;
  newChannelId?: string | null;
  maxChannels?: number;
}): { ok: true } | { ok: false; reason: VocalTempJoinRefusal } {
  if (!input.settings.enabled || !input.settings.hubChannelId) return { ok: false, reason: 'disabled' };
  if (input.isBot) return { ok: false, reason: 'bot' };
  if (!input.newChannelId || input.newChannelId !== input.settings.hubChannelId) return { ok: false, reason: 'not_hub' };
  if (input.oldChannelId === input.newChannelId) return { ok: false, reason: 'already_in_hub' };
  const active = input.settings.activeChannels ?? [];
  if (active.some((a) => a.ownerId === input.userId)) return { ok: false, reason: 'already_owner' };
  if (active.length >= (input.maxChannels ?? VOCAL_TEMP_MAX_CHANNELS)) return { ok: false, reason: 'limit' };
  return { ok: true };
}

export function updateVocalTempOccupancy(state: VocalTempState, occupied: boolean, now: number): VocalTempState {
  if (occupied) return state.emptySince === null ? state : { ...state, emptySince: null };
  return state.emptySince === null ? { ...state, emptySince: now } : state;
}

export function shouldDeleteVocalTemp(state: VocalTempState, opts: {
  now: number;
  occupied: boolean;
  channelMissing?: boolean;
  graceMs?: number;
  maxLifetimeMs?: number;
}): boolean {
  if (opts.channelMissing) return true;
  if (opts.now - state.createdAt >= (opts.maxLifetimeMs ?? VOCAL_TEMP_MAX_LIFETIME_MS)) return true;
  if (opts.occupied) return false;
  const grace = opts.graceMs ?? VOCAL_TEMP_EMPTY_GRACE_MS;
  return state.emptySince !== null && opts.now - state.emptySince >= grace;
}

export interface VocalTempReconcileResult {
  keep: VocalTempState[];
  orphanIds: string[];
  deleteIds: string[];
}

/** Garde-fou d'état : oublie les salons disparus, supprime les vides expirés et borne la réserve. */
export function reconcileVocalTempStates(states: readonly VocalTempState[], opts: {
  liveChannelIds: ReadonlySet<string>;
  occupiedById: ReadonlyMap<string, boolean>;
  now: number;
  maxChannels?: number;
}): VocalTempReconcileResult {
  const keep: VocalTempState[] = [];
  const orphanIds: string[] = [];
  const deleteIds: string[] = [];
  for (const state of states) {
    if (!opts.liveChannelIds.has(state.channelId)) {
      orphanIds.push(state.channelId);
      continue;
    }
    const occupied = opts.occupiedById.get(state.channelId) ?? false;
    const next = updateVocalTempOccupancy(state, occupied, opts.now);
    if (shouldDeleteVocalTemp(next, { now: opts.now, occupied })) {
      deleteIds.push(state.channelId);
      continue;
    }
    keep.push(next);
  }
  return {
    keep: keep.slice(-(opts.maxChannels ?? VOCAL_TEMP_MAX_CHANNELS)),
    orphanIds,
    deleteIds,
  };
}
