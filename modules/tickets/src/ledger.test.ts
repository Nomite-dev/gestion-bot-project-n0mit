import { describe, expect, it } from 'vitest';
import {
  planTicketReconciliation,
  ticketActiveKey,
  ticketDtoSchema,
  ticketEventTypeSchema,
  ticketFormInputSchema,
  ticketIdempotencyKey,
  validateTicketFormAnswers,
} from './ledger';

describe('tickets — ledger, formulaires et réconciliation', () => {
  it('génère les clés actives et d’idempotence stables', () => {
    expect(ticketActiveKey('b1', 'g1', 'u1')).toBe('b1:g1:u1');
    expect(ticketIdempotencyKey('b1', 'g1', 'u1', 'interaction-42')).toBe('ticket-open:b1:g1:u1:interaction-42');
    expect(ticketIdempotencyKey('b1', 'g1', 'u1', 'interaction-42')).toBe(ticketIdempotencyKey('b1', 'g1', 'u1', 'interaction-42'));
  });

  it('valide les DTO Zod des tickets et des événements', () => {
    const ticket = ticketDtoSchema.parse({
      id: 't1', botId: 'b1', guildId: 'g1', channelId: 'c1', userId: 'u1', subject: 'Aide', status: 'open',
      activeKey: 'b1:g1:u1', idempotencyKey: 'ticket-open:b1:g1:u1:i1', createdAt: '2026-12-20T11:00:00Z',
    });
    expect(ticket.activeKey).toBe('b1:g1:u1');
    expect(ticket.createdAt instanceof Date).toBe(true);
    expect(ticketDtoSchema.safeParse({ id: 't1', botId: 'b1', guildId: 'g1', channelId: 'c1', userId: 'u1', status: 'archived', createdAt: new Date() }).success).toBe(false);
    expect(ticketEventTypeSchema.safeParse('created').success).toBe(true);
    expect(ticketEventTypeSchema.safeParse('inconnu').success).toBe(false);
  });

  it('valide les champs et réponses d’un formulaire de ticket', () => {
    const form = ticketFormInputSchema.parse({
      name: 'Demande d’aide',
      fields: [
        { id: 'sujet', label: 'Sujet', required: true, maxLength: 5 },
        { id: 'detail', label: 'Détail', style: 'paragraph' },
      ],
    });
    expect(validateTicketFormAnswers(form.fields, { sujet: ' ok ', detail: 'bonjour' })).toEqual({ ok: true, data: { sujet: 'ok', detail: 'bonjour' } });
    expect(validateTicketFormAnswers(form.fields, { sujet: '   ' }).ok).toBe(false);
    expect(validateTicketFormAnswers(form.fields, { sujet: 'trop long' }).ok).toBe(false);
    expect(ticketFormInputSchema.safeParse({
      name: 'Doublon',
      fields: [{ id: 'x', label: 'X' }, { id: 'x', label: 'Y' }],
    }).success).toBe(false);
  });

  it('planifie la réconciliation Discord/PostgreSQL sans doublon d’activeKey', () => {
    const rows = [
      { id: 't1', channelId: 'c1', userId: 'u1', status: 'open', activeKey: null },
      { id: 't2', channelId: 'gone', userId: 'u2', status: 'open', activeKey: null },
      { id: 't3', channelId: 'c3', userId: 'u3', status: 'closed', activeKey: null },
      { id: 't4', channelId: 'c4', userId: 'u1', status: 'open', activeKey: null },
    ];
    const plan = planTicketReconciliation(rows, new Set(['c1', 'c4']), 'b1', 'g1');
    expect(plan.orphanIds).toEqual(['t2']);
    expect(plan.activeKeyBackfills).toEqual([{ id: 't1', activeKey: 'b1:g1:u1' }]);
  });
});
