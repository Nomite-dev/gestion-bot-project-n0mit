import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('@nomite/database', () => ({
  prisma: new Proxy({}, { get: () => ({ findMany: vi.fn(async () => []), findUnique: vi.fn(async () => null), findFirst: vi.fn(async () => null), create: vi.fn(async () => ({})), upsert: vi.fn(async () => ({})), update: vi.fn(async () => ({})), delete: vi.fn(async () => true), deleteMany: vi.fn(async () => ({ count: 0 })), count: vi.fn(async () => 0) }) }),
  sanctionEvents: { on: () => {} },
}));

import { ContainerBuilder, MessageFlags, type MessageCreateOptions } from 'discord.js';
import { VERSION } from './changelog';
import { loadAppEmojiManifest } from './app-emojis';
import { publishAppEmojiEntries, resetActiveAppEmojis } from './app-emoji-registry';
import {
  DIAGNOSTICS_V2_CHARTER_ICONS,
  DIAGNOSTICS_V2_DOMAIN,
  DIAGNOSTICS_V2_TITLE,
  buildDiagnosticV2Text,
  buildStatisticsV2Text,
  buildStatsV2Text,
  diagnosticVerdict,
  maskDiagnosticLine,
  tallyDiagnosticChecks,
} from './diagnostics-v2';
import { buildSpecV2Payload, sendSpecWithV2Fallback } from './components-v2-response';
import { REGISTRY, SLASH_JSON } from './commands';
import { planSlashSync } from './slash-sync';
import type { ServerHealthSummary } from './server-summary';

const ROOT = process.cwd();
const manifestPath = join(ROOT, 'apps/bot/assets/app-emojis/manifest.json');

function publishTwelveCustomEmojis() {
  const manifest = loadAppEmojiManifest(manifestPath);
  publishAppEmojiEntries(
    manifest.icons.map((icon, index) => ({
      key: icon.key,
      domain: icon.domain,
      name: icon.name,
      emoji: '<:' + icon.name + ':' + String(930000000000000000n + BigInt(index)) + '>',
      unicode: icon.fallback,
      source: 'custom' as const,
    })),
  );
  return manifest;
}

function containerOf(payload: MessageCreateOptions) {
  return (payload.components![0] as unknown as ContainerBuilder).toJSON() as unknown as {
    type: number;
    components: Array<{ type: number; content?: string }>;
  };
}

const checks = [
  '\u2705 Permission : Gérer les rôles',
  '\u2705 Salon de journal',
  '\u274C Salon d accueil',
  '\u26AA Rôle automatique',
];

afterEach(() => {
  resetActiveAppEmojis();
});

describe('V2-110 diagnostic et passation en Components V2 avec repli embed', () => {
  it('construit un Container 17 + TextDisplay 10 avec les 12 emojis', () => {
    const manifest = publishTwelveCustomEmojis();
    expect(manifest.icons).toHaveLength(12);
    expect(DIAGNOSTICS_V2_CHARTER_ICONS).toBe(12);

    const text = buildDiagnosticV2Text({ guildName: 'Serveur test', checks, deadRefs: ['salon 123 introuvable'], partnerLine: '✅ Connectée', botLine: 'bot · ping 40 ms' });
    for (const icon of manifest.icons) expect(text, icon.key).toContain('<:' + icon.name + ':');
    expect(text).toContain(DIAGNOSTICS_V2_TITLE);
    expect(text).toContain('Diagnostic');
    expect(text).toContain('Passation');
    expect(text).toContain('Domaines de la charte');

    const payload = buildSpecV2Payload({ title: 'Diagnostic du serveur', domain: DIAGNOSTICS_V2_DOMAIN, v2Text: text }, DIAGNOSTICS_V2_DOMAIN);
    expect(payload).not.toBeNull();
    expect(Object.keys(payload!).sort()).toEqual(['components', 'flags']);
    expect(payload!.flags).toBe(MessageFlags.IsComponentsV2);
    expect('content' in payload!).toBe(false);
    expect('embeds' in payload!).toBe(false);

    const json = containerOf(payload!);
    expect(json.type).toBe(17);
    expect(json.components[0]?.type).toBe(10);
    expect(json.components[0]?.content).toBe(text);
  });

  it('compte les etats et rend un verdict honnete', () => {
    const tally = tallyDiagnosticChecks(checks);
    expect(tally).toEqual({ ok: 2, warn: 0, fail: 1, absent: 1 });
    expect(diagnosticVerdict(tally)).toContain('A CORRIGER');
    expect(diagnosticVerdict({ ok: 3, warn: 0, fail: 0, absent: 0 })).toContain('OK');
  });

  it('masque tout secret, jeton ou licence dans le rendu', () => {
    const dirty = buildDiagnosticV2Text({
      guildName: 'Serveur token=abc123',
      checks: ['✅ licence NT-1111-2222-3333-4444', '❌ clé sk-live-secret'],
      partnerLine: 'clé VH_PARTNER_KEY=supersecret',
      botLine: 'authorization: Bearer abc.def.ghi',
    });
    expect(dirty).not.toContain('NT-1111-2222-3333-4444');
    expect(dirty).not.toContain('sk-live-secret');
    expect(dirty).not.toContain('supersecret');
    expect(maskDiagnosticLine('api_key=abc123')).not.toContain('abc123');
    expect(dirty).toContain('[licence masquee]');
  });

  it('borne le rendu a 4000 caracteres et tronque proprement', () => {
    const many = Array.from({ length: 400 }, (_, i) => '\u2705 Controle ' + i + ' : salon ' + i);
    const long = buildDiagnosticV2Text({ guildName: 'Serveur', checks: many });
    expect(long.length).toBeLessThanOrEqual(4000);

    const short = buildDiagnosticV2Text({ guildName: 'Serveur', checks }, 180);
    expect(short.length).toBeLessThanOrEqual(180);
    expect(short.endsWith('\u2026')).toBe(true);

    const statsText = buildStatisticsV2Text({ guildName: 'Serveur', members: 42, sanctions: 3, tickets: 7, giveaways: 1 });
    expect(statsText).toContain('42');
    expect(statsText.length).toBeLessThanOrEqual(4000);
  });

  it('rend la synthese sante et audit de /stats sans secret', () => {
    const health = {
      ok: true,
      status: 'ok',
      statusLabel: 'Operationnel',
      guilds: 2,
      pingMs: 110,
      uptimeSec: 60,
      version: '0.4.0',
      revision: 'f290195a53f3',
      modulesTotal: 21,
      modulesActive: 21,
      modulesCut: [],
      intentsMissing: [],
      automationsAvailable: true,
      automationsEnabled: true,
      automationsLoaded: 0,
      automationFailures: 0,
      lastError: null,
      alerts: ['aucune alerte'],
      pilotage: { ok: true, status: 'ok', modules: 21, configured: 21, partial: 0, unconfigured: 0, disabled: 0, unknown: 0, cut: 0, cacheOk: true, caches: 19, auditTracked: 0, alerts: [] },
      digest: 'Digest serveur\nOperationnel',
    } as unknown as ServerHealthSummary;
    const text = buildStatsV2Text({ health, guilds: 2, pingMs: 110, plan: 'free', version: '0.4.0' });
    expect(text).toContain('Sante et audit');
    expect(text).toContain('21/21');
    expect(text).toContain('f290195a53f3');
    expect(text).toContain('aucune alerte');
    expect(text.length).toBeLessThanOrEqual(4000);
    expect(buildStatsV2Text({ health: null, guilds: 1, pingMs: 9, plan: 'free', version: '0.4.0' })).toContain('indisponible');
  });

  it('envoie en V2 puis replie sur l embed si Discord refuse le payload', async () => {
    const v2Text = buildDiagnosticV2Text({ guildName: 'Serveur', checks });
    const spec = { title: 'Diagnostic du serveur', domain: DIAGNOSTICS_V2_DOMAIN, v2Text };
    const legacy = { embeds: [{ toJSON: () => ({ title: 'Diagnostic du serveur', description: checks.join('\n') }) }] } as unknown as MessageCreateOptions;

    const okSender = vi.fn(async (_payload: MessageCreateOptions) => true);
    expect(await sendSpecWithV2Fallback(okSender, spec, legacy, { category: DIAGNOSTICS_V2_DOMAIN })).toEqual({ mode: 'v2' });
    expect(okSender.mock.calls[0]![0].flags).toBe(MessageFlags.IsComponentsV2);

    const sent: MessageCreateOptions[] = [];
    const refused = vi.fn(async (payload: MessageCreateOptions) => {
      sent.push(payload);
      if (payload.flags === MessageFlags.IsComponentsV2) throw Object.assign(new Error('Invalid Form Body'), { code: 50035 });
      return true;
    });
    const onFallback = vi.fn();
    const result = await sendSpecWithV2Fallback(refused, spec, legacy, { category: DIAGNOSTICS_V2_DOMAIN, onFallback });
    expect(result.mode).toBe('legacy');
    expect(result.reason).toBe('refuse');
    expect(onFallback).toHaveBeenCalledWith(expect.objectContaining({ reason: 'refuse' }));
    expect(sent).toHaveLength(2);
    expect(sent[1]!.flags).toBeUndefined();
  });

  it('branche les vues diagnostic, statistiques et stats sur le rendu V2', () => {
    const module = readFileSync(join(ROOT, 'apps/bot/src/diagnostics-v2.ts'), 'utf8');
    expect(module).not.toContain('IsComponentsV2');
    expect(module).not.toContain('ContainerBuilder');

    const packs = readFileSync(join(ROOT, 'apps/bot/src/packs3.ts'), 'utf8');
    expect(packs).toContain('buildDiagnosticV2Text(');
    expect(packs).toContain('buildStatisticsV2Text(');

    const commands = readFileSync(join(ROOT, 'apps/bot/src/commands.ts'), 'utf8');
    expect(commands).toContain('buildStatsV2Text(');

    const bots = readFileSync(join(ROOT, 'apps/bot/src/bots.ts'), 'utf8');
    expect(bots).toContain('v2Rows: panel.components as unknown as ReadonlyArray<ActionRowBuilder<ButtonBuilder>>');
    expect((bots.match(/Repli Components V2 vers embed/g) ?? []).length).toBeGreaterThanOrEqual(4);
  });

  it('garde les invariants : version 0.4.0, slash 435 / 223 / 23, 25 migrations et 12 emojis', () => {
    expect(VERSION).toBe('0.5.0');
    const rappelPayload = { name: 'rappel', description: 'Creer, lister ou annuler un rappel personnel borne.', options: [{ type: 3, name: 'action', description: 'Action', required: true, choices: [{ name: 'Creer', value: 'creer' }] }] };
    const autresModules = Array.from({ length: 19 }, (_, i) => ({ name: 'module-neutre-' + String(i + 1).padStart(2, '0'), description: 'Commande de module existante' }));
    const plan = planSlashSync({ moduleCommands: [rappelPayload, ...autresModules], botCommands: SLASH_JSON });
    expect(REGISTRY.all()).toHaveLength(415);
    expect(plan.counts.available).toBe(435);
    expect(plan.counts.unique).toBe(223);
    expect(plan.counts.skipped).toBe(23);

    const migrations = readdirSync(join(ROOT, 'packages/database/prisma/migrations'), { withFileTypes: true })
      .filter((directory) => directory.isDirectory() && readFileSync(join(ROOT, 'packages/database/prisma/migrations', directory.name, 'migration.sql'), 'utf8').length > 0).length;
    expect(migrations).toBe(25);

    expect(loadAppEmojiManifest(manifestPath).icons).toHaveLength(12);
  });
});
