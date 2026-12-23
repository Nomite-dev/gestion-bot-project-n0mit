import { describe, expect, it } from 'vitest';
import {
  auditExportToCsv,
  auditExportToJson,
  buildAuditExport,
  pseudonymize,
  scrubText,
} from './audit-export-pack';

const rows = [
  { id: 'evt-2', at: '2026-12-23T10:00:00Z', module: 'tickets' as const, action: 'ticket.close', actorId: '111111111111111111', targetId: '222222222222222222', note: 'ferme par <@333333333333333333>' },
  { id: 'evt-1', at: '2026-12-23T09:00:00Z', module: 'moderation' as const, action: 'ban', actorId: '111111111111111111', targetId: null, note: 'contact a@b.fr, jeton abcdefghijklmnopqrstuvwx' },
];

describe('export d audit masque', () => {
  it('pseudonymise de facon stable et dependante du sel', () => {
    const a = pseudonymize('123', 'sel-a');
    expect(a).toBe(pseudonymize('123', 'sel-a'));
    expect(a).not.toBe(pseudonymize('123', 'sel-b'));
    expect(a?.startsWith('ref_')).toBe(true);
    expect(pseudonymize(null, 'sel-a')).toBeNull();
  });

  it('nettoie mentions, courriels, identifiants et jetons', () => {
    const out = scrubText('salut <@123456789012345678> ecris a x@y.fr id 123456789012345678 jeton abcdefghijklmnopqrstuvwx');
    expect(out).not.toContain('123456789012345678');
    expect(out).not.toContain('x@y.fr');
    expect(out).not.toContain('abcdefghijklmnopqrstuvwx');
    expect(out).toContain('@membre');
    expect(out).toContain('[courriel]');
    expect(out).toContain('[jeton]');
  });

  it('trie les lignes et ne laisse aucun identifiant brut', () => {
    const env = buildAuditExport(rows, { salt: 'sel', generatedAt: '2026-12-23T12:00:00.000Z' });
    expect(env.total).toBe(2);
    expect(env.rows[0]?.action).toBe('ban');
    expect(env.rows[1]?.action).toBe('ticket.close');
    const serialized = JSON.stringify(env);
    expect(serialized).not.toContain('111111111111111111');
    expect(serialized).not.toContain('222222222222222222');
    expect(env.anonymise).toBe(true);
  });

  it('peut retirer les notes a la demande', () => {
    const env = buildAuditExport(rows, { salt: 'sel', keepNote: false });
    expect(env.rows.every((row) => row.note === null)).toBe(true);
  });

  it('produit un CSV a en-tete fixe et echappe les separateurs', () => {
    const csv = auditExportToCsv(buildAuditExport(rows, { salt: 'sel' }));
    const lines = csv.split('\n');
    expect(lines[0]).toBe('id,at,module,action,acteur,cible,note');
    expect(lines).toHaveLength(3);
    expect(csv).not.toContain('111111111111111111');
  });

  it('produit un JSON valide et relisible', () => {
    const env = buildAuditExport(rows, { salt: 'sel' });
    const parsed = JSON.parse(auditExportToJson(env));
    expect(parsed.total).toBe(2);
    expect(parsed.rows).toHaveLength(2);
  });
});
