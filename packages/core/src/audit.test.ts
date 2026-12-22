import { describe, expect, it } from 'vitest';
import { AuditEntryError, DEPLOYMENT_RUNBOOK, buildRollbackPlan, createAdminAuditEntry, formatAuditLine, redactAuditMetadata } from './audit';

describe('manager — journal d’audit admin', () => {
  it('masque les secrets dans les métadonnées', () => {
    const out = redactAuditMetadata({ token: 'abc', nested: { password: 'p', apiKey: 'k', visible: 'ok' }, list: [{ secretValue: 'x', n: 1 }] });
    expect(out.token).toBe('[masqué]');
    expect((out.nested as Record<string, unknown>).password).toBe('[masqué]');
    expect((out.nested as Record<string, unknown>).apiKey).toBe('[masqué]');
    expect((out.nested as Record<string, unknown>).visible).toBe('ok');
    expect((out.list as Array<Record<string, unknown>>)[0]?.secretValue).toBe('[masqué]');
  });
  it('assainit aussi les chaines sensibles des metadonnees, listes et champs', () => {
    const metadata = redactAuditMetadata({
      note: 'Authorization: Bearer abc.def.ghi',
      url: 'postgresql://user:motdepasse@host/db',
      list: ['vhp_partner12345678', { deeper: 'ghp_abcdefgh12345678' }],
      encryptionKey: 'valeur-de-cle',
      partnerKey: 'valeur-partenaire',
    });
    const flat = JSON.stringify(metadata);
    expect(flat).not.toContain('abc.def');
    expect(flat).not.toContain('motdepasse');
    expect(flat).not.toContain('vhp_partner');
    expect(flat).not.toContain('ghp_abcdef');
    expect(flat).not.toContain('valeur-de-cle');
    expect((metadata as Record<string, unknown>).encryptionKey).toBe('[masqué]');
    expect((metadata as Record<string, unknown>).partnerKey).toBe('[masqué]');
    const entry = createAdminAuditEntry({
      actorId: 'Bearer acteur-secret',
      action: 'token=action-secret',
      target: 'vhp_cible12345678',
      guildId: 'postgresql://user:guildpass@host/db',
      metadata: { message: 'password=motdepasse-audit' },
    }, 0);
    const rendered = JSON.stringify(entry) + '\n' + formatAuditLine(entry);
    expect(rendered).not.toContain('acteur-secret');
    expect(rendered).not.toContain('action-secret');
    expect(rendered).not.toContain('vhp_cible');
    expect(rendered).not.toContain('guildpass');
    expect(rendered).not.toContain('motdepasse-audit');
  });

  it('crée une entrée horodatée et formatée', () => {
    const entry = createAdminAuditEntry({ actorId: 'u1', action: 'module.restart', target: 'tickets', metadata: { authorization: 'Bearer x' } }, 0);
    expect(entry.id).toHaveLength(36);
    expect(entry.createdAt).toBe('1970-01-01T00:00:00.000Z');
    expect(entry.metadata.authorization).toBe('[masqué]');
    expect(formatAuditLine(entry)).toContain('u1 module.restart cible=tickets');
  });
  it('refuse une entrée sans acteur ou action', () => {
    expect(() => createAdminAuditEntry({ actorId: '', action: 'x' })).toThrow(AuditEntryError);
    expect(() => createAdminAuditEntry({ actorId: 'u1', action: ' ' })).toThrow(AuditEntryError);
  });
});

describe('manager — runbook et rollback', () => {
  it('expose un runbook de déploiement sans secret', () => {
    expect(DEPLOYMENT_RUNBOOK.length).toBeGreaterThanOrEqual(5);
    expect(DEPLOYMENT_RUNBOOK.join(' ')).toMatch(/health/i);
    expect(DEPLOYMENT_RUNBOOK.join(' ')).toMatch(/rollback/i);
  });
  it('construit un plan de rollback seulement pour deux déploiements distincts', () => {
    const plan = buildRollbackPlan({ serviceId: 'srv-1', currentDeployId: 'dep-new', previousDeployId: 'dep-old', reason: 'health rouge', requestedBy: 'admin' });
    expect(plan.safeToRun).toBe(true);
    expect(plan.requiresApproval).toBe(true);
    expect(plan.steps.join(' ')).toContain('dep-old');
    expect(buildRollbackPlan({ serviceId: 'srv-1', currentDeployId: 'dep-same', previousDeployId: 'dep-same', reason: 'test', requestedBy: 'admin' }).safeToRun).toBe(false);
  });
});
