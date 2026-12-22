import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CHANGELOG, VERSION } from './changelog';

const ROOT = process.cwd();
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');

describe('V2-74 — sharding : inventaire memoire et isolation par shard', () => {
  it('publie la version 0.3.10 avec une note dediee', () => {
    expect(CHANGELOG.some((note) => note.version === '0.3.10')).toBe(true);
    expect(VERSION).toBe(CHANGELOG[0]?.version);
    expect(read('apps/bot/src/changelog.ts')).toContain("version: '0.3.10'");
    const note = read('docs/v2-74-sharding-isolation.md');
    expect(note).toContain('V2-74');
    expect(note).toContain('435 / 223 / 23');
    expect(note).toContain('aucune migration');
  });

  it('documente le garde-fou et un inventaire P0/P1/P2 exploitable', () => {
    const doc = read('docs/sharding.md');
    expect(doc).toContain('ShardIsolationGuard');
    expect(doc).toContain('shardOwnershipForGuild');
    expect(doc).toContain('foreign-shard');
    expect(doc).toContain('invalid-guild');
    expect(doc).toContain('### P0');
    expect(doc).toContain('### P1');
    expect(doc).toContain('### P2');
    expect(doc).toContain('giveawayTimer');
    expect(doc).toContain('retentionTimer');
    expect(doc).toContain('joinTracker');
    expect(doc).toContain('sessionCsrf');
    expect(doc).toContain('PanelPostRateLimiter');
    expect(doc).toContain('partnerProfileCache');
    expect(doc).toContain('AlertThrottle.sentAt');
    expect(doc).toContain('PostgreSQL ou Redis');
    expect(doc).toContain('435 / 223 / 23');
  });

  it('expose le garde-fou pur et ses methodes dans sharding.ts', () => {
    const src = read('apps/bot/src/sharding.ts');
    expect(src).toContain('export function shardOwnershipForGuild');
    expect(src).toContain('export class ShardIsolationGuard');
    expect(src).toContain('runIfOwned(guildId: string, handler: () => void)');
    expect(src).toContain('filterOwnedGuilds(guildIds: Iterable<string>)');
    expect(src).toContain('export function createShardIsolationGuard');
    expect(src).toContain("reason: 'invalid-guild'");
    expect(src).toContain("reason: 'foreign-shard'");
    expect(src).not.toContain('process.exit');
  });
});
