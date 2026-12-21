import { describe, expect, it } from 'vitest';
import { antiRaidAlertTitle, planAntiRaidAction } from './guard';

describe('V2-61 — mode simulation AntiRaid', () => {
  it('ne demande aucune application réelle en dry-run, même en urgence critique', () => {
    const plan = planAntiRaidAction({ dryRun: true, action: 'quarantine', urgency: 'critique', hasQuarantineRole: true });
    expect(plan.simulated).toBe(true);
    expect(plan.apply).toBe(false);
    expect(plan.action).toBe('timeout');
    expect(plan.label).toContain('[SIMULATION]');
  });

  it('applique l’action graduée hors simulation et garde l’alerte seule sans sanction', () => {
    expect(planAntiRaidAction({ dryRun: false, action: 'kick', urgency: 'alerte', hasQuarantineRole: true })).toEqual({
      simulated: false,
      apply: true,
      action: 'kick',
      label: 'expulsion',
    });
    expect(planAntiRaidAction({ dryRun: false, action: 'alert', urgency: 'critique', hasQuarantineRole: false }).apply).toBe(false);
  });

  it('préfixe les alertes simulées sans modifier les alertes réelles', () => {
    expect(antiRaidAlertTitle('Raid détecté', true)).toBe('[SIMULATION] Raid détecté');
    expect(antiRaidAlertTitle('Raid détecté', false)).toBe('Raid détecté');
  });
});
