import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CHANGELOG, VERSION } from './changelog';

const ROOT = process.cwd();
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');

describe('V2-73 — securite continue sans fuite de secrets', () => {
  it('documente la rotation idempotente et les controles obligatoires', () => {
    const doc = read('docs/rotation-secrets.md');
    expect(doc).toContain('reencryptSecret');
    expect(doc).toContain('idempotent');
    expect(doc).toContain('BOT_ENCRYPTION_KEY');
    expect(doc).toContain('ADMIN_TOKEN');
    expect(doc).toContain('Journalisation et audit sans secrets');
    expect(doc).toContain('Ne jamais activer un niveau de journalisation');
  });

  it('conserve la version 0.3.9 documentee dans le changelog', () => {
    expect(CHANGELOG.some((note) => note.version === '0.3.9')).toBe(true);
    expect(VERSION).toBe(CHANGELOG[0]?.version);
    expect(read('apps/bot/src/changelog.ts')).toContain("version: '0.3.9'");
    expect(read('docs/v2-73-securite-continue.md')).toContain('V2-73');
    expect(read('docs/v2-73-securite-continue.md')).toContain('435 / 223 / 23');
  });

  it('cable le masquage dans audit, logger, securite HTTP et permissions', () => {
    const audit = read('packages/core/src/audit.ts');
    expect(audit).toContain('redactSecrets');
    expect(audit).toContain('redactAuditValue');
    expect(audit).toContain('encryption[-_]?key');
    const logger = read('packages/core/src/logger.ts');
    expect(logger).toContain('redactSecrets(msg)');
    expect(logger).toContain('{ ...safeMeta, t:');
    const httpSecurity = read('apps/bot/src/http-security.ts');
    expect(httpSecurity).toContain('maxEntries');
    expect(httpSecurity).toContain('get size()');
    expect(httpSecurity).toContain('encodeURIComponent(value)');
    const invite = read('apps/bot/src/invite-permissions.ts');
    expect(invite).toContain('PermissionFlagsBits.ManageGuild');
    expect(invite).not.toContain('PermissionFlagsBits.Administrator');
    expect(invite).not.toContain('PermissionFlagsBits.MentionEveryone');
    expect(invite).not.toContain('PermissionFlagsBits.ManageWebhooks');
  });
});
