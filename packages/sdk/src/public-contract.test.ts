import { describe, expect, it } from 'vitest';
import * as sdk from './index';
import {
  assertSdkCompatibility,
  EXTENSION_API_VERSION,
  getSdkPublicContract,
  SDK_CONTRACT_VERSION,
  SDK_PUBLIC_FUNCTIONS,
  SDK_PUBLIC_SURFACE,
  validateExtensionContract,
} from './index';

describe('V2-07 — contrat public du SDK stabilisé', () => {
  it('expose une version stable 2.0.0 et une surface gelée', () => {
    expect(SDK_CONTRACT_VERSION).toBe('2.0.0');
    expect(SDK_PUBLIC_SURFACE.sdkVersion).toBe('2.0.0');
    expect(Object.isFrozen(SDK_PUBLIC_SURFACE)).toBe(true);
    expect(Object.isFrozen(SDK_PUBLIC_SURFACE.functions)).toBe(true);
    expect(getSdkPublicContract()).toBe(SDK_PUBLIC_SURFACE);
  });

  it('garantit que chaque fonction documentée est réellement exportée par le paquet', () => {
    const exported = sdk as unknown as Record<string, unknown>;
    for (const name of SDK_PUBLIC_FUNCTIONS) expect(typeof exported[name], name).toBe('function');
    expect(typeof (exported.ModuleContractError)).toBe('function');
  });

  it('valide le contrat d’extension School RP et refuse les versions incompatibles', () => {
    const school = { id: 'school-rp', name: 'School RP v2 (extension)', version: '2.0.0', sdkVersion: '2.0.0', apiVersion: EXTENSION_API_VERSION, capabilities: ['commands'], webhookEvents: ['ticket.created'], permissions: ['school-rp.config', 'school-rp.view'] };
    expect(validateExtensionContract(school)).toEqual({ ok: true, errors: [] });
    expect(assertSdkCompatibility(school)).toEqual({ compatible: true });
    expect(assertSdkCompatibility({ sdkVersion: '2.0.0', apiVersion: 99 }).compatible).toBe(false);
    expect(assertSdkCompatibility({ sdkVersion: '1.9.0', apiVersion: EXTENSION_API_VERSION }).compatible).toBe(false);
    expect(assertSdkCompatibility({ sdkVersion: 'brouillon', apiVersion: EXTENSION_API_VERSION }).compatible).toBe(false);
  });
});
