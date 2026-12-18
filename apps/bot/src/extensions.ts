import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Command } from './commands';

export interface ExtensionManifest {
  name: string;
  version?: string;
  description?: string;
  author?: string;
  category?: string;
  commands?: Array<{ name: string; description: string; response?: string; permission?: string }>;
}

export interface LoadedExtension {
  id: string;
  manifest: ExtensionManifest;
  commands: number;
  error?: string;
}

export interface ExtensionLoadResult {
  dir: string;
  extensions: LoadedExtension[];
  commands: Command[];
}

const PERMISSIONS: Record<string, bigint> = {
  admin: 8n,
  manageguild: 32n,
  manageroles: 268435456n,
  managechannels: 16n,
  moderatemembers: 1099511627776n,
  banmembers: 4n,
  kickmembers: 2n,
  managemessages: 8192n,
};

function permissionOf(name?: string): bigint | undefined {
  if (!name) return undefined;
  return PERMISSIONS[name.toLowerCase()];
}

function responseFor(text: string) {
  return (ctx: { guild: { name: string } | null; member: { user: { username: string } } | null }) =>
    text
      .replace('{serveur}', ctx.guild ? ctx.guild.name : 'ce serveur')
      .replace('{membre}', ctx.member ? ctx.member.user.username : 'toi');
}

/**
 * Charge les extensions declarees dans MODULES_DIR (ou apps/bot/extensions).
 * Chaque dossier contient un manifest.json decrivant ses commandes.
 * Une extension cassee n empeche jamais le bot de demarrer : elle est
 * seulement marquee en erreur et visible dans le panneau.
 */
export function loadExtensions(logger?: { warn: (msg: string, meta?: unknown) => void }): ExtensionLoadResult {
  const primary = resolve(process.env.MODULES_DIR || join(process.cwd(), 'apps/bot/extensions'));
  const fallback = resolve(process.cwd(), 'apps/bot/extensions');
  const dirs = primary === fallback ? [primary] : [primary, fallback];
  const result: ExtensionLoadResult = { dir: dirs.join(' + '), extensions: [], commands: [] };
  const seen = new Set<string>();

  for (const dir of dirs) {
  if (!existsSync(dir)) continue;

  let entries: string[] = [];
  try {
    entries = readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
  } catch {
    continue;
  }

  for (const name of entries) {
    if (seen.has(name)) continue;
    seen.add(name);
    const manifestPath = join(dir, name, 'manifest.json');
    if (!existsSync(manifestPath)) continue;
    try {
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as ExtensionManifest;
      if (!manifest.name || !Array.isArray(manifest.commands)) throw new Error('manifest invalide');
      const commands: Command[] = [];
      for (const c of manifest.commands.slice(0, 50)) {
        if (!c.name || !c.description) continue;
        commands.push({
          name: c.name.toLowerCase().replace(/[^a-z0-9-]/g, ''),
          category: manifest.category || 'Utilite',
          description: (c.description || manifest.description || manifest.name).slice(0, 100),
          permission: permissionOf(c.permission),
          run: async (ctx) => ({ title: manifest.name + (manifest.version ? ' v' + manifest.version : ''), description: responseFor(c.response || c.description || '')(ctx) }),
        });
      }
      result.extensions.push({ id: name, manifest, commands: commands.length });
      result.commands.push(...commands);
    } catch (err) {
      result.extensions.push({ id: name, manifest: { name }, commands: 0, error: String(err instanceof Error ? err.message : err) });
      logger?.warn('Extension en erreur', { extension: name, error: String(err) });
    }
  }
  }

  return result;
}
