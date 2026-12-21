import { describe, expect, it } from 'vitest';
import { formatAutomodEvent, formatAutomodReport, planAutomodAction } from './guard';

describe('V2-61 — mode simulation Automod', () => {
  it('ne planifie aucune suppression ni exclusion en dry-run', () => {
    expect(planAutomodAction({ action: 'timeout', timeoutMinutes: 30, dryRun: true })).toEqual({
      simulated: true,
      deleteMessage: false,
      timeoutMinutes: null,
    });
  });

  it('planifie les effets réels uniquement hors simulation', () => {
    expect(planAutomodAction({ action: 'delete', timeoutMinutes: 30, dryRun: false })).toEqual({
      simulated: false,
      deleteMessage: true,
      timeoutMinutes: null,
    });
    expect(planAutomodAction({ action: 'timeout', timeoutMinutes: 30, dryRun: false })).toEqual({
      simulated: false,
      deleteMessage: true,
      timeoutMinutes: 30,
    });
  });

  it('journalise clairement [SIMULATION] sans objet réel', () => {
    expect(formatAutomodEvent({ rule: 'invitation', reason: 'invitation Discord', guildName: 'Serveur test', simulated: true })).toBe(
      '[SIMULATION] Automod (invitation) sur Serveur test : invitation Discord',
    );
    const report = formatAutomodReport({ userId: 'u1', channelId: 'c1', reason: 'invitation Discord', actionLabel: 'suppression du message', simulated: true });
    expect(report.title).toBe('Automod — simulation');
    expect(report.description).toContain('Aucune action Discord appliquée');
    expect(report.reaction).toContain('Simulation');
    expect(formatAutomodEvent({ rule: 'mot', reason: 'mot interdit', guildName: 'G', simulated: false }).startsWith('[SIMULATION]')).toBe(false);
  });
});
