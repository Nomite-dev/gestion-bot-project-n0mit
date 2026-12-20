import { describe, expect, it } from 'vitest';
import {
  actionIdempotencyKey,
  antiRaidActionDtoSchema,
  antiRaidIncidentDtoSchema,
  failureStatus,
  isTimeoutError,
  parseAntiRaidActionDto,
} from './incidents';

describe('AntiRaid — DTO et idempotence', () => {
  it('valide les DTO Zod et rejette les statuts inconnus', () => {
    const action = parseAntiRaidActionDto({
      id: 'a1', incidentId: 'i1', idempotencyKey: actionIdempotencyKey('i1', 'kick', 'u1'),
      kind: 'kick', targetId: 'u1', status: 'APPLIED', attempts: 1, appliedAt: '2026-12-20T10:00:00Z',
    });
    expect(action.status).toBe('APPLIED');
    expect(action.appliedAt instanceof Date).toBe(true);
    expect(antiRaidActionDtoSchema.safeParse({ id: 'a', incidentId: 'i', idempotencyKey: 'k', kind: 'kick', status: 'DONE', attempts: 1 }).success).toBe(false);
    expect(antiRaidIncidentDtoSchema.safeParse({ id: 'i1', botId: 'b', guildId: 'g', kind: 'raid', status: 'OPEN', startedAt: new Date() }).success).toBe(true);
  });
  it('produit une clé idempotence stable par cible', () => {
    expect(actionIdempotencyKey('i1', 'timeout', 'u1')).toBe('i1:timeout:u1');
    expect(actionIdempotencyKey('i1', 'quarantine', null)).toBe('i1:quarantine:guild');
    expect(actionIdempotencyKey('i1', 'timeout', 'u1')).toBe(actionIdempotencyKey('i1', 'timeout', 'u1'));
  });
  it('classe les timeouts en UNKNOWN et les autres échecs en FAILED', () => {
    expect(isTimeoutError(Object.assign(new Error('request timed out'), { name: 'TimeoutError' }))).toBe(true);
    expect(isTimeoutError({ code: 'ETIMEDOUT' })).toBe(true);
    expect(isTimeoutError(new Error('Missing Permissions'))).toBe(false);
    expect(failureStatus(new Error('The operation was aborted'))).toBe('UNKNOWN');
    expect(failureStatus(new Error('Missing Permissions'))).toBe('FAILED');
  });
});
