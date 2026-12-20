import { describe, expect, it } from 'vitest';
import { EXTENSION_API_VERSION } from './contracts';
import {
  authorizeExtensionCapability,
  authorizeExtensionPermission,
  authorizedCapabilities,
  EXTENSION_ACCESS_DEFAULT,
  KNOWN_EXTENSION_CAPABILITIES,
  validateExtensionManifestStrict,
} from './permissions';

const base = { id: 'school-rp', name: 'School RP', version: '2.0.0', sdkVersion: '2.0.0', apiVersion: EXTENSION_API_VERSION, capabilities: ['commands', 'events'], webhookEvents: ['ticket.created'], permissions: ['school-rp.config', 'school-rp.view'] };

describe('V2-08 — permissions et capacités des extensions', () => {
  it('accepte un manifeste strict valide et normalise les tableaux par défaut', () => {
    const out = validateExtensionManifestStrict(base);
    expect(out.ok).toBe(true);
    if (out.ok) expect(out.contract.capabilities).toEqual(['commands', 'events']);
    const minimal = validateExtensionManifestStrict({ ...base, capabilities: undefined, webhookEvents: undefined, permissions: undefined });
    expect(minimal.ok).toBe(true);
    if (minimal.ok) expect(minimal.contract.capabilities).toEqual([]);
  });

  it('refuse les champs inconnus, doublons, formats invalides et capacités inconnues', () => {
    expect(validateExtensionManifestStrict({ ...base, extra: true }).ok).toBe(false);
    expect(validateExtensionManifestStrict({ ...base, permissions: ['school.view', 'school.view'] }).ok).toBe(false);
    expect(validateExtensionManifestStrict({ ...base, permissions: ['view'] }).ok).toBe(false);
    expect(validateExtensionManifestStrict({ ...base, capabilities: ['Bad Cap'] }).ok).toBe(false);
    const unknownCap = validateExtensionManifestStrict({ ...base, capabilities: ['commands', 'root-shell'] });
    expect(unknownCap.ok).toBe(false);
    if (!unknownCap.ok) expect(unknownCap.errors[0]).toContain('capacité inconnue');
  });

  it('applique le refus par défaut pour les capacités', () => {
    expect(EXTENSION_ACCESS_DEFAULT.effect).toBe('deny');
    expect(Object.isFrozen(EXTENSION_ACCESS_DEFAULT)).toBe(true);
    expect(authorizeExtensionCapability(base, 'commands').allowed).toBe(true);
    expect(authorizeExtensionCapability(base, 'webhooks')).toEqual({ allowed: false, reason: 'capacité non déclarée : webhooks' });
    expect(authorizeExtensionCapability(base, 'root-shell').allowed).toBe(false);
    expect(authorizeExtensionCapability(null, 'commands').allowed).toBe(false);
    expect(authorizeExtensionCapability(base, '').allowed).toBe(false);
  });

  it('applique le refus par défaut pour les permissions et interdit les jokers', () => {
    expect(authorizeExtensionPermission(base, 'school-rp.view').allowed).toBe(true);
    expect(authorizeExtensionPermission(base, 'school-rp.delete').allowed).toBe(false);
    expect(authorizeExtensionPermission(base, 'school-rp.*').allowed).toBe(false);
    expect(authorizeExtensionPermission(base, '*').allowed).toBe(false);
    expect(authorizeExtensionPermission(undefined, 'school-rp.view').allowed).toBe(false);
    expect(authorizedCapabilities(base)).toEqual(['commands', 'events']);
    expect(authorizedCapabilities({ capabilities: ['commands', 'root-shell'] })).toEqual(['commands']);
    expect(KNOWN_EXTENSION_CAPABILITIES).toContain('commands');
  });
});
