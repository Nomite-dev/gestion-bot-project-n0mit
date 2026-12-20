import { describe, expect, it } from 'vitest';
import { EXTENSION_API_VERSION, FROZEN_V2_INTERFACES, OUTBOUND_WEBHOOK_EVENT_TYPES, validateExtensionContract } from './contracts';
import { DEFAULT_QUARANTINE_POLICY, evaluateQuarantine } from './quarantine';

describe('V1.1-16 — contrats SDK V2 et garde-fous de quarantaine', () => {
  it('valide un contrat d’extension V2 et refuse les champs inconnus', () => {
    const valid = { id: 'school-rp', name: 'School RP', version: '2.0.0', sdkVersion: '2.0.0', apiVersion: EXTENSION_API_VERSION, capabilities: ['commands'], webhookEvents: ['ticket.created'], permissions: ['school.view'] };
    expect(validateExtensionContract(valid)).toEqual({ ok: true, errors: [] });
    const invalid = validateExtensionContract({ ...valid, apiVersion: 99, extra: true });
    expect(invalid.ok).toBe(false);
    expect(invalid.errors.length).toBeGreaterThan(0);
    expect(FROZEN_V2_INTERFACES.outboundWebhook.events).toEqual(OUTBOUND_WEBHOOK_EVENT_TYPES);
    expect(Object.isFrozen(FROZEN_V2_INTERFACES)).toBe(true);
    expect(Object.isFrozen(FROZEN_V2_INTERFACES.outboundWebhook.events)).toBe(true);
  });

  it('met en quarantaine les événements inconnus, signatures invalides et cibles privées', () => {
    expect(evaluateQuarantine({ type: 'ticket.created', payloadBytes: 1200, signatureValid: true, targetUrl: 'https://hooks.example.com/event' })).toEqual({ allowed: true, quarantine: false, reasons: [] });
    const unknown = evaluateQuarantine({ type: 'unknown.event', payloadBytes: 10, signatureValid: true });
    expect(unknown.allowed).toBe(false);
    expect(unknown.reasons).toContain('événement sortant inconnu');
    const bad = evaluateQuarantine({ type: 'ticket.created', payloadBytes: DEFAULT_QUARANTINE_POLICY.maxPayloadBytes + 1, signatureValid: false, targetUrl: 'http://127.0.0.1:3000/hook', retries: 9 });
    expect(bad.allowed).toBe(false);
    expect(bad.quarantine).toBe(true);
    expect(bad.reasons).toEqual(expect.arrayContaining(['charge utile hors limite', 'signature absente ou invalide', 'cible réseau privée ou locale interdite', 'trop de tentatives']));
  });
});
