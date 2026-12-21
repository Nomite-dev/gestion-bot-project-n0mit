import { describe, expect, it } from 'vitest';
import {
  classifySensitiveAudit,
  DANGEROUS_PERMISSION_MASK,
  hasDangerousPermissions,
  permissionBits,
  selectDangerousRoles,
  sensitiveActionLabel,
} from './sensitive';

describe('V2-63 — garde ciblée AntiRaid', () => {
  it('détecte les permissions dangereuses sous forme bigint, nombre ou chaîne', () => {
    expect(hasDangerousPermissions(1n << 3n)).toBe(true);
    expect(hasDangerousPermissions(String(Number(1n << 28n)))).toBe(true);
    expect(hasDangerousPermissions(['ManageWebhooks'])).toBe(true);
    expect(hasDangerousPermissions(1n << 10n)).toBe(false);
    expect(permissionBits('Administrator,ManageRoles')).toBe((1n << 3n) | (1n << 28n));
    expect(DANGEROUS_PERMISSION_MASK & (1n << 3n)).toBe(1n << 3n);
  });

  it('classe création/modification de webhook comme sensible', () => {
    expect(classifySensitiveAudit('webhook_create')).toMatchObject({ sensitive: true, reason: 'Création de webhook' });
    expect(classifySensitiveAudit('webhook_update')).toMatchObject({ sensitive: true, reason: 'Modification de webhook' });
    expect(sensitiveActionLabel('webhook_create')).toBe('création de webhook');
  });

  it('distingue un ajout réel de permission dangereuse sur un rôle', () => {
    const admin = String(1n << 3n);
    expect(classifySensitiveAudit('role_update', [{ key: 'permissions', old_value: '0', new_value: admin }]).sensitive).toBe(true);
    expect(classifySensitiveAudit('role_update', [{ key: 'permissions', old_value: admin, new_value: admin }]).sensitive).toBe(false);
    expect(classifySensitiveAudit('role_create', [{ key: 'permissions', new_value: ['ManageRoles'] }]).sensitive).toBe(true);
    expect(classifySensitiveAudit('role_update', [{ key: 'name', old_value: 'A', new_value: 'B' }]).sensitive).toBe(false);
  });

  it('détecte un overwrite de salon qui accorde une permission dangereuse', () => {
    const overwrite = (allow: string) => [{ id: 'role1', type: 0, allow, deny: '0' }];
    expect(classifySensitiveAudit('channel_update', [{ key: 'permission_overwrites', old_value: overwrite('0'), new_value: overwrite(String(1n << 29n)) }]).sensitive).toBe(true);
    expect(classifySensitiveAudit('channel_update', [{ key: 'permission_overwrites', old_value: overwrite(String(1n << 29n)), new_value: overwrite(String(1n << 29n)) }]).sensitive).toBe(false);
    expect(classifySensitiveAudit('channel_update', [{ key: 'permission_overwrites', old_value: overwrite('0'), new_value: overwrite(String(1n << 10n)) }]).sensitive).toBe(false);
  });

  it('sélectionne les rôles dangereux retirables, sans les rôles gérés ni trop hauts', () => {
    const roles = [
      { id: 'admin', permissions: 1n << 3n, position: 2 },
      { id: 'webhook', permissions: 1n << 29n, position: 3 },
      { id: 'bot', permissions: 1n << 3n, position: 1, managed: true },
      { id: 'top', permissions: 1n << 3n, position: 9 },
      { id: 'cite', permissions: 1n << 10n, position: 1 },
    ];
    expect(selectDangerousRoles(roles, { maxPosition: 5 })).toEqual(['admin', 'webhook']);
    expect(selectDangerousRoles(roles, { configuredRoleIds: ['cite', 'top'], maxPosition: 9 })).toEqual(['cite']);
  });
});
