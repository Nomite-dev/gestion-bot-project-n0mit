import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { COMMANDS, REGISTRY, SLASH_JSON, findCommand } from './commands';
import { SLASH_COMMAND_GROUPS, SLASH_SUBCOMMAND_LIMIT } from './slash-groups';
import { planSlashSync } from './slash-sync';
import { RETENTION_INTERVAL_MS, RETENTION_POLICY_KEYS, RETENTION_POLICY_DAYS } from './data-retention';
import { runRetentionSweep, type GdprStore } from './gdpr';

const bad = new RegExp(['\u00c3[\u0080-\u00bf]', '\u00e2\u0080[\u0098-\u009d]'].join('|'));
const previousPublicUrl = process.env.PUBLIC_URL;
const rappelPayload = {
  name: 'rappel',
  description: 'Créer, lister ou annuler un rappel personnel borné.',
  options: [{ type: 3, name: 'action', description: 'Action', required: true }],
};
const autresModules = Array.from({ length: 19 }, (_, i) => ({
  name: 'module-neutre-' + String(i + 1).padStart(2, '0'),
  description: 'Commande de module existante',
}));

afterEach(() => {
  if (previousPublicUrl === undefined) delete process.env.PUBLIC_URL;
  else process.env.PUBLIC_URL = previousPublicUrl;
});

describe('V2-71 — RGPD, rétention et liens légaux dans /infos', () => {
  it('ajoute les liens Confidentialité et Conditions dans /infos via PUBLIC_URL', async () => {
    process.env.PUBLIC_URL = 'https://bot.example.test/base/';
    const command = findCommand('infos');
    expect(command).toBeTruthy();
    expect(COMMANDS.filter((item) => item.name === 'infos')).toHaveLength(1);
    const out = await command!.run({
      botId: 'b1', channelId: 'c1', guild: null, member: null, args: [], prefix: '!',
      licence: 'NT-TEST', plan: 'free', botName: 'Nomite', guildCount: 2, uptimeSec: 120, pingMs: 10,
    } as never);
    const privacy = out.fields?.find((field) => field.name === 'Confidentialité');
    const terms = out.fields?.find((field) => field.name === 'Conditions');
    expect(privacy?.value).toContain('[Politique de confidentialité](https://bot.example.test/base/confidentialite)');
    expect(terms?.value).toContain("[Conditions d'utilisation](https://bot.example.test/base/conditions)");
  });

  it('vérifie la politique de rétention planifiée et le balayage complet', async () => {
    const tables = ['botEvent','automationActionReceipt','xpGrant','antiRaidIncident','auditLog','giveaway','pollRecord','ticketEvent','ticketTranscript','economyTransaction','sanction','arrivalVerification'];
    const store: Record<string, any> = {};
    const calls: Record<string, any> = {};
    for (const table of tables) {
      store[table] = { deleteMany: async (args: any) => { calls[table] = args; return { count: 1 }; } };
    }
    const now = Date.UTC(2026, 11, 22);
    const out = await runRetentionSweep(store as unknown as GdprStore, now);
    expect(RETENTION_INTERVAL_MS).toBe(6 * 60 * 60 * 1000);
    expect(Object.keys(out.counts).sort()).toEqual([...RETENTION_POLICY_KEYS].sort());
    expect(out.counts.botEvents).toBe(1);
    expect(calls.ticketTranscript.where.expiresAt.lt.getTime()).toBe(now);
    expect(calls.auditLog.where.createdAt.lt.getTime()).toBe(now - RETENTION_POLICY_DAYS.auditLogs * 86400000);
  });

  it('vérifie que guildDelete déclenche la purge RGPD du serveur', () => {
    const source = readFileSync(join(process.cwd(), 'apps/bot/src/bots.ts'), 'utf8');
    expect(source).toContain('client.on(Events.GuildDelete');
    expect(source).toContain('purgeGuildData(prisma as unknown as GdprStore');
    expect(source).toContain('client.on(Events.GuildCreate');
  });

  it('conserve les compteurs slash 435 / 223 / 23 et l’intégrité des alias', () => {
    expect(REGISTRY.duplicates).toEqual([]);
    expect(REGISTRY.invalid).toEqual([]);
    expect(REGISTRY.aliasConflicts).toEqual([]);
    const plan = planSlashSync({ moduleCommands: [rappelPayload, ...autresModules], botCommands: SLASH_JSON });
    expect(plan.counts.available).toBe(435);
    expect(plan.counts.unique).toBe(223);
    expect(plan.counts.skipped).toBe(23);
    expect(SLASH_COMMAND_GROUPS.every((group) => group.children.length <= SLASH_SUBCOMMAND_LIMIT)).toBe(true);
  });

  it('ne laisse aucun mojibake dans les fichiers V2-71', () => {
    const files = [
      'apps/bot/src/commands.ts',
      'apps/bot/src/gdpr.ts',
      'apps/bot/src/gdpr.test.ts',
      'apps/bot/src/v271-rgpd-infos.test.ts',
      'apps/bot/src/changelog.ts',
      'docs/rgpd.md',
      'docs/v2-71-rgpd-infos.md',
    ];
    for (const rel of files) {
      const text = readFileSync(join(process.cwd(), rel), 'utf8');
      expect(text.length, rel).toBeGreaterThan(20);
      expect(bad.test(text), rel).toBe(false);
    }
    expect(readFileSync(join(process.cwd(), 'docs/v2-71-rgpd-infos.md'), 'utf8')).toContain('vérification');
  });
});
