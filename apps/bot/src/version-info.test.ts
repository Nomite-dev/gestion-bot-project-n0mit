import { afterEach, describe, expect, it } from 'vitest';
import { CHANGELOG, VERSION } from './changelog';
import { EXTRA_PACKS } from './packs3';
import type { Ctx } from './commands';
import {
  buildVersionEmbed,
  githubRepoFromEnv,
  localRecentNotes,
  resolveVersionSummary,
  revisionFromEnv,
  shortRevision,
  type VersionFetch,
} from './version-info';

const ENV_KEYS = ['RENDER_GIT_COMMIT', 'GITHUB_SHA', 'GITHUB_RELEASES_REPO', 'GITHUB_REPOSITORY', 'GITHUB_TOKEN', 'GH_TOKEN'] as const;
const saved = new Map<string, string | undefined>();
for (const key of ENV_KEYS) saved.set(key, process.env[key]);

afterEach(() => {
  for (const key of ENV_KEYS) {
    const value = saved.get(key);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

function ctx(): Ctx {
  return {
    botId: 'discord',
    channelId: 'chan',
    guild: null,
    member: null,
    args: [],
    prefix: '!',
    licence: 'NT-••••-••••-••••-1234',
    plan: 'premium',
    botName: 'Nomite',
    guildCount: 2,
    uptimeSec: 3600,
    pingMs: 42,
  };
}

describe('V2-54 — ?version et révision', () => {
  it('lit la révision Render/GitHub et la tronque proprement', () => {
    expect(revisionFromEnv({ RENDER_GIT_COMMIT: ' 94b6292619efda18b2e614bdab1943b8c2716dfe ' })).toBe('94b6292619efda18b2e614bdab1943b8c2716dfe');
    expect(revisionFromEnv({ GITHUB_SHA: 'abcdef1234567890' })).toBe('abcdef1234567890');
    expect(revisionFromEnv({})).toBeNull();
    expect(shortRevision('94b6292619efda18b2e614bdab1943b8c2716dfe')).toBe('94b6292619ef');
    expect(shortRevision(null)).toBe('inconnue');
  });

  it('sans GitHub configuré, replie immédiatement sur le changelog embarqué', async () => {
    let called = 0;
    const fetchImpl: VersionFetch = async () => { called += 1; return { ok: true, status: 200, json: async () => [] }; };
    const summary = await resolveVersionSummary({
      env: { RENDER_GIT_COMMIT: '94b6292619efda18b2e614bdab1943b8c2716dfe' },
      fetchImpl,
    });
    expect(called).toBe(0);
    expect(summary.version).toBe(VERSION);
    expect(summary.revisionShort).toBe('94b6292619ef');
    expect(summary.notesSource).toBe('local');
    expect(summary.fallbackReason).toBe('github_non_configure');
    expect(summary.notes.length).toBe(Math.min(3, CHANGELOG.length));
    expect(summary.notes[0]?.version).toBe(VERSION);
    const embed = buildVersionEmbed(summary, ctx());
    expect(embed.title).toContain('Nomite ' + VERSION);
    expect(embed.description).toContain('•');
    expect(JSON.stringify(embed)).toContain('94b6292619ef');
    expect(JSON.stringify(embed)).toContain('changelog embarqué');
  });

  it('reconnaît un dépôt GitHub valide et ignore les valeurs invalides', () => {
    expect(githubRepoFromEnv({ GITHUB_RELEASES_REPO: 'Nomite-dev/gestion-bot-project-n0mit' })).toBe('Nomite-dev/gestion-bot-project-n0mit');
    expect(githubRepoFromEnv({ GITHUB_REPOSITORY: 'pas un depot' })).toBeNull();
    expect(githubRepoFromEnv({})).toBeNull();
  });

  it('utilise GitHub Releases quand configuré et joignable', async () => {
    let seenUrl = '';
    let seenAuth = '';
    const fetchImpl: VersionFetch = async (url, init) => {
      seenUrl = url;
      seenAuth = init.headers.authorization ?? '';
      return {
        ok: true,
        status: 200,
        json: async () => [
          { tag_name: 'v2.54.0', name: 'Version 2.54', published_at: '2026-12-21T15:00:00Z', body: '- Version enrichie\n- Mapping XP corrigé' },
          { tag_name: 'v2.53.0', name: 'Connecteurs', published_at: '2026-12-21T14:00:00Z', body: '' },
        ],
      };
    };
    const summary = await resolveVersionSummary({
      env: { GITHUB_RELEASES_REPO: 'Nomite-dev/gestion-bot-project-n0mit', GITHUB_TOKEN: 'ghp_test' },
      fetchImpl,
    });
    expect(seenUrl).toBe('https://api.github.com/repos/Nomite-dev/gestion-bot-project-n0mit/releases?per_page=5');
    expect(seenAuth).toBe('Bearer ghp_test');
    expect(summary.notesSource).toBe('github');
    expect(summary.notes).toHaveLength(2);
    expect(summary.notes[0]).toMatchObject({ version: '2.54.0', titre: 'Version 2.54', date: '2026-12-21' });
    expect(summary.notes[0]?.points).toEqual(['Version enrichie', 'Mapping XP corrigé']);
    const embed = buildVersionEmbed(summary, ctx());
    expect(JSON.stringify(embed)).toContain('GitHub Releases');
    expect(embed.footer).toContain('2026-12-21');
  });

  it('replie sur le changelog embarqué si GitHub répond en erreur, renvoie du vide ou dépasse le délai', async () => {
    const env = { GITHUB_RELEASES_REPO: 'Nomite-dev/gestion-bot-project-n0mit' };
    const errorFetch: VersionFetch = async () => ({ ok: false, status: 503, json: async () => ({ message: 'down' }) });
    const down = await resolveVersionSummary({ env, fetchImpl: errorFetch });
    expect(down.notesSource).toBe('local');
    expect(down.fallbackReason).toBe('github_indisponible');
    expect(JSON.stringify(buildVersionEmbed(down, ctx()))).toContain('repli : GitHub indisponible');

    const emptyFetch: VersionFetch = async () => ({ ok: true, status: 200, json: async () => [] });
    const empty = await resolveVersionSummary({ env, fetchImpl: emptyFetch });
    expect(empty.notesSource).toBe('local');
    expect(empty.fallbackReason).toBe('github_indisponible');

    const throwingFetch: VersionFetch = async () => { throw new Error('réseau'); };
    const thrown = await resolveVersionSummary({ env, fetchImpl: throwingFetch });
    expect(thrown.notesSource).toBe('local');

    const hangingFetch: VersionFetch = () => new Promise(() => {});
    const started = Date.now();
    const timedOut = await resolveVersionSummary({ env, fetchImpl: hangingFetch, timeoutMs: 20 });
    expect(timedOut.notesSource).toBe('local');
    expect(timedOut.fallbackReason).toBe('github_indisponible');
    expect(Date.now() - started).toBeLessThan(500);
  });

  it('localRecentNotes borne la lecture et reste sur le changelog embarqué', () => {
    expect(localRecentNotes(1)).toHaveLength(1);
    expect(localRecentNotes(99).length).toBeLessThanOrEqual(10);
    expect(localRecentNotes(2)[0]?.version).toBe(VERSION);
  });

  it('la commande ?version (alias nouveautes) expose version, révision et notes récentes', async () => {
    delete process.env.GITHUB_RELEASES_REPO;
    delete process.env.GITHUB_REPOSITORY;
    process.env.RENDER_GIT_COMMIT = '94b6292619efda18b2e614bdab1943b8c2716dfe';
    const command = EXTRA_PACKS.find((c) => c.name === 'version');
    expect(command).toBeTruthy();
    expect(command?.alias).toContain('nouveautes');
    const embed = await command!.run(ctx());
    expect(embed.title).toContain(VERSION);
    const text = JSON.stringify(embed);
    expect(text).toContain('v' + VERSION);
    expect(text).toContain('94b6292619ef');
    expect(text).toContain('Nouveautés récentes');
    expect(text).toContain(CHANGELOG[0]!.titre);
    expect(text).toContain('changelog embarqué');
  });
});
