import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  SCHOOLBOT_BRIDGE_HEADERS,
  SCHOOLBOT_BRIDGE_MAX_TEXT_LENGTH,
  SchoolbotBridgeGuard,
  buildSchoolbotIncidentPreview,
  buildSchoolbotStaffReview,
  createSchoolbotBridge,
  handleSchoolbotRequest,
  maskSchoolbotIdentifier,
  maskSchoolbotText,
  sanitizeSchoolbotStatus,
  schoolbotBridgeConfig,
  signSchoolbotRequest,
} from '../src/schoolbot-bridge';

const ROOT = process.cwd();

const SECRET = 'schoolbot-secret-de-test-0123456789abcdef';
const NOW = Date.parse('2026-12-23T12:00:00Z');

function env(overrides: Record<string, string> = {}): Record<string, string> {
  return {
    SCHOOLBOT_BRIDGE_ENABLED: 'true',
    SCHOOLBOT_BRIDGE_HMAC_SECRET: SECRET,
    ...overrides,
  };
}

function signed(method: string, path: string, body: string, options: { secret?: string; timestamp?: string; nonce?: string } = {}) {
  const timestamp = options.timestamp ?? String(NOW);
  const nonce = options.nonce ?? 'nonce-0123456789abcdef';
  const signature = signSchoolbotRequest({ method, path, timestamp, nonce, body, secret: options.secret ?? SECRET });
  return {
    method,
    path,
    headers: {
      [SCHOOLBOT_BRIDGE_HEADERS.timestamp]: timestamp,
      [SCHOOLBOT_BRIDGE_HEADERS.nonce]: nonce,
      [SCHOOLBOT_BRIDGE_HEADERS.signature]: signature,
    },
    rawBody: body,
  };
}

describe('pont SchoolBot n0mit : opt-in et HMAC', () => {
  it('reste desactive par defaut, sans secret ni route active', async () => {
    const config = schoolbotBridgeConfig({});
    expect(config.enabled).toBe(false);
    expect(config.configured).toBe(false);
    expect(config.active).toBe(false);
    expect(config.reason).toBe('opt-in absent');
    expect(JSON.stringify(config)).not.toContain(SECRET);

    const bridge = createSchoolbotBridge({ env: {}, now: () => NOW });
    expect(bridge.status()).toMatchObject({ active: false, configured: false });
    const response = await bridge.handle(signed('POST', '/api/schoolbot/v1/status', '{}'));
    expect(response.status).toBe(503);
    expect(response.body).toMatchObject({ ok: false, reason: 'disabled' });
  });

  it('exige un opt-in explicite et un secret d au moins 32 caracteres', () => {
    expect(schoolbotBridgeConfig({ SCHOOLBOT_BRIDGE_ENABLED: 'true' }).reason).toBe('secret absent');
    expect(schoolbotBridgeConfig(env({ SCHOOLBOT_BRIDGE_HMAC_SECRET: 'trop-court' }))).toMatchObject({ enabled: true, configured: false, active: false, reason: 'secret trop court' });
    expect(schoolbotBridgeConfig(env({ SCHOOLBOT_BRIDGE_ENABLED: '0' }))).toMatchObject({ enabled: false, active: false });
    const active = schoolbotBridgeConfig(env());
    expect(active).toMatchObject({ enabled: true, configured: true, active: true, reason: 'actif' });
    expect(active.secretLength).toBe(SECRET.length);
    expect(active.timestampSkewMs).toBe(5 * 60_000);
  });

  it('accepte une requete signee et publie un statut sans secret', async () => {
    const guard = new SchoolbotBridgeGuard({ env: env(), now: () => NOW });
    expect(guard.active).toBe(true);
    expect(guard.status()).toMatchObject({ protocol: '1', active: true, configured: true });
    expect(JSON.stringify(guard.status())).not.toContain(SECRET);

    const response = await handleSchoolbotRequest(signed('GET', '/api/schoolbot/v1/ping', ''), { guard, now: () => NOW });
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ ok: true, protocol: '1' });
    expect(JSON.stringify(response.body)).not.toContain(SECRET);
  });

  it('rejette une signature invalide, un horodatage expire et un rejeu', async () => {
    const guard = new SchoolbotBridgeGuard({ env: env(), now: () => NOW });
    const wrong = await handleSchoolbotRequest(signed('POST', '/api/schoolbot/v1/status', '{}', { secret: 'mauvais-secret-de-test-0123456789abcdef' }), { guard, now: () => NOW });
    expect(wrong.status).toBe(401);
    expect(wrong.body).toMatchObject({ reason: 'signature' });

    const stale = await handleSchoolbotRequest(signed('POST', '/api/schoolbot/v1/status', '{}', { timestamp: String(NOW - 20 * 60_000), nonce: 'nonce-stale-0123456789' }), { guard, now: () => NOW });
    expect(stale.status).toBe(401);
    expect(stale.body).toMatchObject({ reason: 'timestamp' });

    const first = await handleSchoolbotRequest(signed('POST', '/api/schoolbot/v1/status', '{"instanceId":"123456789012345678"}'), { guard, now: () => NOW });
    expect(first.status).toBe(200);
    const replay = await handleSchoolbotRequest(signed('POST', '/api/schoolbot/v1/status', '{"instanceId":"123456789012345678"}'), { guard, now: () => NOW });
    expect(replay.status).toBe(409);
    expect(replay.body).toMatchObject({ reason: 'replay' });
  });

  it('refuse un corps hors bornes et les routes inconnues', async () => {
    const guard = new SchoolbotBridgeGuard({ env: env(), now: () => NOW });
    const big = 'x'.repeat(40 * 1024);
    const oversized = await handleSchoolbotRequest(signed('POST', '/api/schoolbot/v1/status', big, { nonce: 'nonce-bigbody-01234567' }), { guard, now: () => NOW });
    expect(oversized.status).toBe(413);

    const unknown = await handleSchoolbotRequest(signed('POST', '/api/schoolbot/v1/inconnu', '{}', { nonce: 'nonce-unknown-0123456' }), { guard, now: () => NOW });
    expect(unknown.status).toBe(404);

    const outside = await handleSchoolbotRequest(signed('POST', '/api/autre', '{}', { nonce: 'nonce-outside-0123456' }), { guard, now: () => NOW });
    expect(outside.status).toBe(404);
  });
});

describe('pont SchoolBot n0mit : masquage et revue staff', () => {
  it('retire les champs sensibles et masque les identifiants du statut d instance', async () => {
    const guard = new SchoolbotBridgeGuard({ env: env(), now: () => NOW });
    const body = JSON.stringify({
      instanceId: '123456789012345678',
      version: '2.4.1',
      uptimeSec: 3600.7,
      guilds: 3,
      members: 42,
      modules: { active: 8, total: 12 },
      checks: { ok: 5, warn: 1, error: 0 },
      lastError: 'timeout dans <#123456789012345678> token=abcdefghijklmnopqrstuvwxyz0123456789',
      password: 'motdepasse',
      send_code: '123456',
      apiToken: 'jeton-interdit',
      nested: { sendCodes: ['123456'], secret: 'secret-interdit' },
    });
    const response = await handleSchoolbotRequest(signed('POST', '/api/schoolbot/v1/status', body, { nonce: 'nonce-status-0123456' }), { guard, now: () => NOW });
    expect(response.status).toBe(200);
    const snapshot = response.body.snapshot as Record<string, unknown>;
    expect(snapshot.instance).toBe('…5678');
    expect(snapshot.version).toBe('2.4.1');
    expect(snapshot.modules).toEqual({ active: 8, total: 12 });
    const serialized = JSON.stringify(response.body);
    expect(serialized).not.toContain('motdepasse');
    expect(serialized).not.toContain('jeton-interdit');
    expect(serialized).not.toContain('secret-interdit');
    expect(serialized).not.toContain('abcdefghijklmnopqrstuvwxyz0123456789');
    expect(String(snapshot.lastError)).toContain('<#123456789012345678>');
    expect(response.body.droppedFields).toEqual(expect.arrayContaining(['password', 'send_code', 'apiToken', 'nested.sendCodes', 'nested.secret']));
  });

  it('prepare une synthese d incidents masquee pour la revue staff', () => {
    const review = buildSchoolbotStaffReview(
      {
        instanceId: '987654321098765432',
        incidents: [
          { id: 'inc-1', severity: 'critical', title: 'Cours non publies V2-116', detail: 'mot de passe = azertyuiop1234', at: '2026-12-23T10:00:00Z' },
          { severity: 'warning', title: 'Lenteur du portail', detail: 'token: abcdefghijklmnopqrstuvwxyz012345' },
          { severity: 'info', title: 'Redemarrage planifie' },
        ],
      },
      { now: () => NOW },
    );
    expect(review.count).toBe(3);
    expect(review.highestSeverity).toBe('critique');
    expect(review.instance).toBe('…5432');
    expect(review.createdAt).toBe('2026-12-23T12:00:00.000Z');
    const joined = review.lines.join(' ');
    expect(joined).not.toContain('azertyuiop1234');
    expect(joined).not.toContain('abcdefghijklmnopqrstuvwxyz012345');
    expect(joined).not.toMatch(/V2-\d+/);
    expect(joined).toContain('[critique]');
  });

  it('produit un apercu Components V2 et un repli embed', () => {
    const review = buildSchoolbotStaffReview({ incidents: [{ severity: 'error', title: 'Panne', detail: 'API indisponible' }] }, { now: () => NOW });
    const v2 = buildSchoolbotIncidentPreview(review, { v2Available: true });
    expect(v2.mode).toBe('v2');
    expect(v2.text).toBe(v2.embed.description);
    expect(v2.text.length).toBeLessThanOrEqual(SCHOOLBOT_BRIDGE_MAX_TEXT_LENGTH);
    const payload = v2.payload as { components?: unknown[]; flags?: number };
    expect(Array.isArray(payload.components)).toBe(true);
    expect(payload.components?.length).toBe(1);
    expect(typeof payload.flags).toBe('number');
    expect(v2.text).not.toMatch(/V2-\d+/);

    const legacy = buildSchoolbotIncidentPreview(review, { v2Available: false });
    expect(legacy.mode).toBe('legacy');
    expect(legacy.payload).toBeUndefined();
    expect(legacy.embed.fields.length).toBe(3);
    expect(legacy.embed.description.length).toBeLessThanOrEqual(4096);

    const long = buildSchoolbotIncidentPreview(
      buildSchoolbotStaffReview({ incidents: Array.from({ length: 10 }, (_, index) => ({ severity: 'info', title: 'Incident ' + String(index), detail: 'Le portail a repondu lentement pendant la verification des comptes.' })) }, { now: () => NOW }),
      { v2Available: true, maxLength: 600 },
    );
    expect(long.truncated).toBe(true);
    expect(long.text.length).toBeLessThanOrEqual(600);
    expect(long.text.endsWith('…')).toBe(true);
    expect(long.embed.description.length).toBeLessThanOrEqual(4096);
  });

  it('masque les identifiants et les textes sans casser les mentions', () => {
    expect(maskSchoolbotIdentifier('123456789012345678')).toBe('…5678');
    expect(maskSchoolbotIdentifier('<#123456789012345678>')).toBe('<#123456789012345678>');
    expect(maskSchoolbotIdentifier('')).toBe('inconnu');
    expect(maskSchoolbotText('salon <#123456789012345678> ok', 200)).toContain('<#123456789012345678>');
    expect(maskSchoolbotText('licence NT-1234-5678-9ABC-DEF0 active', 200)).not.toContain('5678-9ABC-DEF0');
    const sanitized = sanitizeSchoolbotStatus({ password: 'x', instanceId: '1' });
    expect(sanitized.droppedFields).toContain('password');
  });

  it('garde le module hors du socle Components V2 brut', () => {
    const source = readFileSync(join(ROOT, 'apps/bot/src/schoolbot-bridge.ts'), 'utf8');
    const forbiddenFlag = ['IsComponents', 'V2'].join('');
    const forbiddenBuilder = ['Container', 'Builder'].join('');
    expect(source.includes(forbiddenFlag)).toBe(false);
    expect(source.includes(forbiddenBuilder)).toBe(false);
  });
});
