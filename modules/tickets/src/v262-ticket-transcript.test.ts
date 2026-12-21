import { describe, expect, it } from 'vitest';
import { canManageTicket, claimDecision } from './helpers';
import {
  buildTicketTranscript,
  clampTranscriptRetentionDays,
  transcriptExpiresAt,
  transcriptFileName,
  TICKET_TRANSCRIPT_MAX_CHARS,
  TICKET_TRANSCRIPT_MAX_MESSAGES,
  type TranscriptMessageInput,
} from './transcript';

describe('V2-62 — transcripts de tickets et prise en charge', () => {
  it('borne la rétention RGPD des transcripts entre 1 et 90 jours', () => {
    expect(clampTranscriptRetentionDays(0)).toBe(1);
    expect(clampTranscriptRetentionDays(30)).toBe(30);
    expect(clampTranscriptRetentionDays(999)).toBe(90);
    expect(clampTranscriptRetentionDays('abc')).toBe(30);
    const now = Date.UTC(2026, 11, 21);
    expect(transcriptExpiresAt(now, 15).toISOString()).toBe('2027-01-05T00:00:00.000Z');
    expect(transcriptFileName('cm-ticket/abc123456789')).toBe('ticket-abc123456789-transcript.txt');
  });

  it('produit un transcript texte trié, borné en messages et en caractères', () => {
    const now = Date.UTC(2026, 11, 21);
    const messages: TranscriptMessageInput[] = Array.from({ length: 140 }, (_, i) => ({
      authorId: 'u1',
      authorTag: 'Membre#0001',
      createdAt: now - (140 - i) * 1000,
      content: 'message ' + i + ' ' + 'x'.repeat(120),
    }));
    const built = buildTicketTranscript({
      ticketId: 'ticket-1', guildId: 'g1', channelId: 'c1', subject: 'Aide', closedByTag: 'Staff#0002', reason: 'Résolu',
      messages, retentionDays: 30, now,
    });
    expect(built.messageCount).toBe(TICKET_TRANSCRIPT_MAX_MESSAGES);
    expect(built.totalMessages).toBe(140);
    expect(built.truncated).toBe(true);
    expect(built.content.length).toBeLessThanOrEqual(TICKET_TRANSCRIPT_MAX_CHARS);
    expect(built.content).toContain('Rétention RGPD : 30 jour(s)');
    expect(built.content).not.toContain('message 0 ');
    expect(built.content).toContain('message 139');
    expect(built.expiresAt.toISOString()).toBe('2027-01-20T00:00:00.000Z');
  });

  it('masque les secrets, nettoie les contrôles et décrit les pièces jointes', () => {
    const now = Date.UTC(2026, 11, 21);
    const built = buildTicketTranscript({
      ticketId: 't1', guildId: 'g1', channelId: 'c1', subject: 'Bug', messages: [
        { authorId: 'u1', authorTag: 'Membre', createdAt: now, content: 'token vhp_secret1234\u0000 ok', attachmentNames: ['capture.png'], embeds: 2 },
      ], now,
    });
    expect(built.content).not.toContain('vhp_secret1234');
    expect(built.content).toContain('[REDACTED]');
    expect(built.content).toContain('[pièce jointe: capture.png]');
    expect(built.content).toContain('[2 embed(s)]');
    expect(built.truncated).toBe(false);
  });

  it('encadre la prise en charge : staff uniquement, réattribution par un gestionnaire', () => {
    expect(canManageTicket({ hasManageChannels: false, supportRoleId: 'staff', actorRoleIds: ['staff'] })).toBe(true);
    expect(canManageTicket({ hasManageChannels: false, supportRoleId: 'staff', actorRoleIds: ['autre'] })).toBe(false);
    expect(canManageTicket({ hasManageChannels: true, supportRoleId: null, actorRoleIds: [] })).toBe(true);
    expect(claimDecision({ actorId: 'a', claimedById: null, hasManageChannels: false })).toEqual({ ok: true });
    expect(claimDecision({ actorId: 'a', claimedById: 'a', hasManageChannels: false })).toEqual({ ok: true });
    expect(claimDecision({ actorId: 'b', claimedById: 'a', hasManageChannels: false })).toEqual({ ok: false, reason: 'claimed_by_other' });
    expect(claimDecision({ actorId: 'b', claimedById: 'a', hasManageChannels: true })).toEqual({ ok: true });
  });
});
