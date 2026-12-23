import { CHANGELOG, VERSION, notesFor, type ReleaseNote } from './changelog';
import type { Ctx, EmbedSpec } from './commands';
import { appEmoji } from './app-emoji-views';
import { EMBED_CHARTER, EMBED_DOMAINS } from './embed-charter';
import { truncateComponentsV2Text } from './components-v2-compat';

export type NotesSource = 'github' | 'local';

export interface VersionFetchResponse {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}

export type VersionFetch = (
  url: string,
  init: { headers: Record<string, string>; signal: AbortSignal },
) => Promise<VersionFetchResponse>;

export interface VersionSummaryOptions {
  env?: Record<string, string | undefined>;
  fetchImpl?: VersionFetch;
  timeoutMs?: number;
  maxNotes?: number;
}

export interface VersionSummary {
  version: string;
  revision: string | null;
  revisionShort: string;
  notesSource: NotesSource;
  notes: ReleaseNote[];
  fallbackReason?: 'github_non_configure' | 'github_indisponible' | 'fetch_indisponible';
}

/** Commit/révision de déploiement : Render en priorité, puis GitHub Actions. */
export function revisionFromEnv(env: Record<string, string | undefined> = process.env): string | null {
  const raw = String(env.RENDER_GIT_COMMIT ?? env.GITHUB_SHA ?? '').trim();
  return raw.length > 0 ? raw : null;
}

export function shortRevision(revision: string | null): string {
  return revision ? revision.slice(0, 12) : 'inconnue';
}

/** Notes embarquées : toujours disponibles, même sans réseau ni configuration GitHub. */
export function localRecentNotes(limit = 3): ReleaseNote[] {
  const max = Math.max(1, Math.min(10, Math.floor(limit)));
  return CHANGELOG.slice(0, max).map((note) => ({ ...note, points: [...note.points] }));
}

export function githubRepoFromEnv(env: Record<string, string | undefined> = process.env): string | null {
  const repo = String(env.GITHUB_RELEASES_REPO ?? env.GITHUB_REPOSITORY ?? '').trim();
  const parts = repo.split('/');
  return parts.length === 2 && parts.every((part) => /^[A-Za-z0-9_.-]+$/.test(part)) ? repo : null;
}

function parseGithubReleases(data: unknown): ReleaseNote[] | null {
  if (!Array.isArray(data)) return null;
  const out: ReleaseNote[] = [];
  for (const item of data.slice(0, 5)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const version = String(obj.tag_name ?? obj.name ?? '').trim().replace(/^v/i, '');
    if (!version) continue;
    const body = String(obj.body ?? '');
    const points = body
      .split(/\r?\n/)
      .map((line) => line.replace(/^[-*•]\s*/, '').trim())
      .filter(Boolean)
      .slice(0, 6);
    out.push({
      version,
      date: String(obj.published_at ?? '').slice(0, 10),
      titre: String(obj.name ?? '').trim() || 'Version ' + version,
      points: points.length ? points : ['Note publiée sur GitHub.'],
    });
  }
  return out.length ? out : null;
}

/** Lecture optionnelle des GitHub Releases, bornée dans le temps ; ne lève jamais. */
export async function fetchGithubNotes(
  repo: string,
  token: string | undefined,
  fetchImpl: VersionFetch,
  timeoutMs = 1500,
): Promise<ReleaseNote[] | null> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => {
        controller.abort();
        resolve(null);
      }, Math.max(1, timeoutMs));
    });
    const headers: Record<string, string> = {
      accept: 'application/vnd.github+json',
      'user-agent': 'nomite-bot',
    };
    if (token) headers.authorization = 'Bearer ' + token;
    const request = (async () => {
      const res = await fetchImpl('https://api.github.com/repos/' + repo + '/releases?per_page=5', {
        headers,
        signal: controller.signal,
      });
      if (!res.ok) return null;
      return parseGithubReleases(await res.json());
    })().catch(() => null);
    return await Promise.race([request, timeout]);
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Résumé version : révision locale, notes GitHub si configurées et joignables,
 * sinon repli immédiat sur le changelog embarqué (jamais bloquant).
 */
export async function resolveVersionSummary(options: VersionSummaryOptions = {}): Promise<VersionSummary> {
  const env = options.env ?? process.env;
  const limit = Math.max(1, Math.min(5, options.maxNotes ?? 3));
  const revision = revisionFromEnv(env);
  const revisionShort = shortRevision(revision);
  const repo = githubRepoFromEnv(env);
  const impl = options.fetchImpl ?? ((globalThis as { fetch?: unknown }).fetch as VersionFetch | undefined);
  if (!repo) {
    return { version: VERSION, revision, revisionShort, notesSource: 'local', notes: localRecentNotes(limit), fallbackReason: 'github_non_configure' };
  }
  if (typeof impl !== 'function') {
    return { version: VERSION, revision, revisionShort, notesSource: 'local', notes: localRecentNotes(limit), fallbackReason: 'fetch_indisponible' };
  }
  const token = String(env.GITHUB_TOKEN ?? env.GH_TOKEN ?? '').trim() || undefined;
  const remote = await fetchGithubNotes(repo, token, impl, options.timeoutMs ?? 1500);
  if (remote && remote.length > 0) {
    return { version: VERSION, revision, revisionShort, notesSource: 'github', notes: remote.slice(0, limit) };
  }
  return { version: VERSION, revision, revisionShort, notesSource: 'local', notes: localRecentNotes(limit), fallbackReason: 'github_indisponible' };
}

export function buildVersionV2Text(summary: VersionSummary, ctx: Pick<Ctx, 'guildCount' | 'pingMs' | 'uptimeSec' | 'licence' | 'plan'>): string {
  const top = summary.notes[0] ?? notesFor(summary.version);
  const points = top.points.slice(0, 6).map((p) => '• ' + p).join('\n') || 'Aucune note pour cette version.';
  const history = summary.notes.map((n) => n.version + ' · ' + n.titre).join('\n') || 'Première version.';
  const source = summary.notesSource === 'github'
    ? 'GitHub Releases'
    : 'changelog embarqué' + (summary.fallbackReason === 'github_indisponible' ? ' (repli : GitHub indisponible)' : '');
  const domainStrip = EMBED_DOMAINS.map((domain) => appEmoji(domain, EMBED_CHARTER[domain].emoji)).join(' ');
  const text = [
    '### ' + appEmoji('general', '📘') + ' Nomite ' + summary.version + ' · ' + top.titre,
    '',
    appEmoji('outils', '🧰') + ' **Version** · v' + summary.version + ' · révision ' + summary.revisionShort,
    appEmoji('activite', '📊') + ' **État** · ' + ctx.guildCount + ' serveur(s) · ' + ctx.pingMs + ' ms · ' + Math.round(ctx.uptimeSec / 60) + ' min',
    appEmoji('owner', '🔑') + ' **Licence** · ' + ctx.licence + ' (' + ctx.plan + ')',
    '',
    '### ' + appEmoji('general', '📘') + ' Nouveautés récentes',
    points,
    '',
    '### ' + appEmoji('administration', '⚙️') + ' Historique',
    history,
    '',
    appEmoji('administration', '⚙️') + ' **Source des notes** · ' + source + ' · ' + (top.date || 'date inconnue'),
    '',
    '**Domaines de la charte** · ' + domainStrip,
  ].join('\n');
  return truncateComponentsV2Text(text);
}

export function buildVersionEmbed(summary: VersionSummary, ctx: Pick<Ctx, 'guildCount' | 'pingMs' | 'uptimeSec' | 'licence' | 'plan'>): EmbedSpec {
  const top = summary.notes[0] ?? notesFor(summary.version);
  const points = top.points.slice(0, 6).map((p) => '• ' + p).join('\n') || 'Aucune note pour cette version.';
  const history = summary.notes.map((n) => n.version + ' · ' + n.titre).join('\n') || 'premiere version';
  const source = summary.notesSource === 'github'
    ? 'GitHub Releases'
    : 'changelog embarqué' + (summary.fallbackReason === 'github_indisponible' ? ' (repli : GitHub indisponible)' : '');
  return {
    title: 'Nomite ' + summary.version + ' · ' + top.titre,
    description: points,
    fields: [
      { name: 'Version', value: 'v' + summary.version + ' · révision ' + summary.revisionShort, inline: true },
      { name: 'Etat', value: ctx.guildCount + ' serveur(s) · ' + ctx.pingMs + ' ms · ' + Math.round(ctx.uptimeSec / 60) + ' min', inline: true },
      { name: 'Licence', value: ctx.licence + ' (' + ctx.plan + ')', inline: true },
      { name: 'Nouveautés récentes', value: history, inline: false },
      { name: 'Source des notes', value: source, inline: true },
    ],
    footer: 'Notes de version · ' + (top.date || 'date inconnue') + ' · ' + source,
    v2Text: buildVersionV2Text(summary, ctx),
  };
}
