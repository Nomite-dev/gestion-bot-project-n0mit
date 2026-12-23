import { describe, expect, it } from 'vitest';
import { MessageFlags } from 'discord.js';
import {
  DIGEST_DEFAULT_MAX_ENTRIES,
  DIGEST_V2_MAX,
  buildDigestSpec,
  buildStaffDigest,
} from './digest-dedup';
import { buildSpecV2Payload } from './components-v2-response';

const now = Date.parse('2026-12-23T18:00:00Z');
const entries = [
  { key: 'a', title: 'Sanction', detail: 'mute 10 min', at: '2026-12-23T17:00:00Z' },
  { key: 'b', title: 'Ticket', detail: 'ouvert', at: '2026-12-23T16:00:00Z' },
  { key: 'a', title: 'Sanction', detail: 'mute 10 min', at: '2026-12-23T17:00:00Z' },
  { key: 'c', title: 'Vieux', detail: 'hors fenetre', at: '2026-12-23T06:00:00Z' },
];

describe('digest staff deduplique', () => {
  it('ecarte doublons, deja envoyes et entrees trop anciennes', () => {
    const result = buildStaffDigest(entries, { now, seen: ['b'] });
    expect(result.kept.map((entry) => entry.key)).toEqual(['a']);
    expect(result.skipped.map((item) => item.reason).sort()).toEqual(['deja_envoye', 'doublon', 'hors_fenetre']);
  });

  it('borne le nombre d entrees retenues', () => {
    const many = Array.from({ length: 8 }, (_, index) => ({
      key: 'k' + index,
      title: 'Entree ' + index,
      detail: 'detail',
      at: '2026-12-23T17:0' + index + ':00Z',
    }));
    const result = buildStaffDigest(many, { now, maxEntries: 3 });
    expect(result.kept).toHaveLength(3);
    expect(result.skipped.filter((item) => item.reason === 'limite')).toHaveLength(5);
  });

  it('utilise cinq entrees par defaut et trie du plus recent au plus ancien', () => {
    expect(DIGEST_DEFAULT_MAX_ENTRIES).toBe(5);
    const result = buildStaffDigest(entries, { now });
    expect(result.kept[0]?.at).toBe('2026-12-23T17:00:00Z');
  });

  it('produit un embed de repli et un texte V2 bornes', () => {
    const result = buildStaffDigest(entries, { now });
    const spec = buildDigestSpec(result);
    expect(spec.title).toBe('Digest staff');
    expect(result.kept).toHaveLength(2);
    expect(spec.fields?.length).toBe(result.kept.length);
    expect((spec.v2Text ?? '').length).toBeLessThanOrEqual(DIGEST_V2_MAX);
    expect(spec.v2Text).toContain('Sanction');
  });

  it('produit un payload Components V2 strict', () => {
    const payload = buildSpecV2Payload(buildDigestSpec(buildStaffDigest(entries, { now })), 'digest');
    expect(payload).not.toBeNull();
    expect(payload?.flags).toBe(MessageFlags.IsComponentsV2);
    expect(payload?.content).toBeUndefined();
    expect(payload?.embeds).toBeUndefined();
  });

  it('gere un digest vide sans erreur', () => {
    const result = buildStaffDigest([], { now });
    expect(result.kept).toHaveLength(0);
    const spec = buildDigestSpec(result);
    expect(spec.fields).toEqual([]);
    expect(spec.v2Text).toContain('Aucune nouveaute');
  });

  it('tronque un digest volumineux a 4 000 caracteres', () => {
    const long = Array.from({ length: 5 }, (_, index) => ({
      key: 'long' + index,
      title: 'Titre ' + index,
      detail: 'x'.repeat(1500),
      at: '2026-12-23T17:00:00Z',
    }));
    const spec = buildDigestSpec(buildStaffDigest(long, { now, maxEntries: 5 }));
    expect((spec.v2Text ?? '').length).toBeLessThanOrEqual(DIGEST_V2_MAX);
    expect((spec.v2Text ?? '').endsWith('\u2026')).toBe(true);
  });
});
