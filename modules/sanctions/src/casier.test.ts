import { describe, expect, it } from 'vitest';
import {
  SANCTION_STATUSES, canTransitionSanction, effectiveSanctionStatus, escalationIdempotencyKey,
  isTerminalSanctionStatus, sanctionDtoSchema, sanctionFailureStatus, sanctionNoteSchema, sanctionStatusSchema,
} from './casier';

describe('casier de modération — cycle et DTO', () => {
  it('expose les six statuts et valide les DTO Zod en gardant type en texte', () => {
    expect([...SANCTION_STATUSES]).toEqual(['PENDING', 'APPLIED', 'FAILED', 'UNKNOWN', 'REVOKED', 'EXPIRED']);
    expect(sanctionStatusSchema.safeParse('ARCHIVED').success).toBe(false);
    const dto = sanctionDtoSchema.parse({ id: 's1', botId: 'b', guildId: 'g', userId: 'u', moderatorId: 'm', type: 'avertissement-personnalise', reason: 'test', status: 'PENDING', createdAt: '2026-12-20T10:00:00Z' });
    expect(dto.type).toBe('avertissement-personnalise');
    expect(dto.createdAt instanceof Date).toBe(true);
    expect(sanctionNoteSchema.safeParse({ id: 'n', sanctionId: 's1', authorId: 'm', content: '   ', createdAt: new Date() }).success).toBe(false);
    expect(sanctionNoteSchema.safeParse({ id: 'n', sanctionId: 's1', authorId: 'm', content: 'contexte', createdAt: new Date() }).success).toBe(true);
  });
  it('autorise uniquement les transitions du cycle et marque les statuts terminaux', () => {
    expect(canTransitionSanction('PENDING', 'APPLIED')).toBe(true);
    expect(canTransitionSanction('PENDING', 'UNKNOWN')).toBe(true);
    expect(canTransitionSanction('APPLIED', 'REVOKED')).toBe(true);
    expect(canTransitionSanction('APPLIED', 'PENDING')).toBe(false);
    expect(canTransitionSanction('REVOKED', 'APPLIED')).toBe(false);
    expect(isTerminalSanctionStatus('EXPIRED')).toBe(true);
    expect(isTerminalSanctionStatus('PENDING')).toBe(false);
  });
  it('passe APPLIED en EXPIRED après échéance et classe les timeouts en UNKNOWN', () => {
    const now = Date.parse('2026-12-20T12:00:00Z');
    expect(effectiveSanctionStatus('APPLIED', '2026-12-20T11:00:00Z', now)).toBe('EXPIRED');
    expect(effectiveSanctionStatus('APPLIED', '2026-12-20T13:00:00Z', now)).toBe('APPLIED');
    expect(effectiveSanctionStatus('REVOKED', '2026-12-20T11:00:00Z', now)).toBe('REVOKED');
    expect(sanctionFailureStatus(Object.assign(new Error('timed out'), { name: 'TimeoutError' }))).toBe('UNKNOWN');
    expect(sanctionFailureStatus(new Error('Missing Permissions'))).toBe('FAILED');
    expect(escalationIdempotencyKey('w1', 'kick', 5)).toBe('auto:w1:kick:5');
  });
});
