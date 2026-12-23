import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Command } from './commands';
import { buildExtensionReplyV2Text } from './tickets-v2';

export interface ExtensionManifest {
  name: string;
  version?: string;
  description?: string;
  author?: string;
  category?: string;
  commands?: Array<{ name: string; title?: string; description: string; response?: string; permission?: string }>;
}

export interface LoadedExtension {
  id: string;
  manifest: ExtensionManifest;
  commands: number;
  /** Noms des commandes réellement chargées, pour le registre et l'aide. */
  commandNames?: string[];
  error?: string;
}

export interface ExtensionLoadResult {
  dir: string;
  extensions: LoadedExtension[];
  commands: Command[];
}

interface WarningLogger {
  warn: (msg: string, meta?: unknown) => void;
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

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function defaultWarn(msg: string, meta?: unknown) {
  // Toujours journaliser, même sans logger injecté : une extension cassée ne doit pas disparaître en silence.
  console.warn(JSON.stringify({ level: 'warn', scope: 'extensions', msg, ...(isRecord(meta) ? meta : { detail: meta }) }));
}

function responseFor(text: string) {
  return (ctx: { guild: { name: string } | null; member: { user: { username: string } } | null }) =>
    text
      .replace('{serveur}', ctx.guild ? ctx.guild.name : 'ce serveur')
      .replace('{membre}', ctx.member ? ctx.member.user.username : 'toi');
}

function validateCommand(raw: unknown, index: number): { name: string; title?: string; description: string; response?: string; permission?: string } {
  if (!isRecord(raw)) throw new Error(`commande ${index + 1} : objet attendu`);
  if (typeof raw.name !== 'string' || !raw.name.trim()) throw new Error(`commande ${index + 1} : nom manquant`);
  if (typeof raw.description !== 'string' || !raw.description.trim()) throw new Error(`commande ${index + 1} (${raw.name}) : description manquante`);
  if (raw.title !== undefined && typeof raw.title !== 'string') throw new Error(`commande ${raw.name} : titre invalide`);
  if (raw.response !== undefined && typeof raw.response !== 'string') throw new Error(`commande ${raw.name} : réponse invalide`);
  if (raw.permission !== undefined) {
    if (typeof raw.permission !== 'string' || !permissionOf(raw.permission)) {
      throw new Error(`commande ${raw.name} : permission inconnue « ${String(raw.permission)} »`);
    }
  }
  const name = raw.name.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 32);
  if (name.length < 1) throw new Error(`commande ${index + 1} : nom invalide après nettoyage`);
  return {
    name,
    ...(typeof raw.title === 'string' && raw.title.trim() ? { title: raw.title.trim().slice(0, 100) } : {}),
    description: raw.description.trim().slice(0, 100),
    ...(raw.response !== undefined ? { response: raw.response } : {}),
    ...(raw.permission !== undefined ? { permission: raw.permission } : {}),
  };
}

function validateManifest(raw: unknown): ExtensionManifest {
  if (!isRecord(raw)) throw new Error('manifest invalide : objet JSON attendu');
  if (typeof raw.name !== 'string' || !raw.name.trim()) throw new Error('manifest invalide : name obligatoire');
  if (raw.name.trim().length > 80) throw new Error('manifest invalide : name trop long');
  for (const key of ['version', 'description', 'author', 'category'] as const) {
    if (raw[key] !== undefined && typeof raw[key] !== 'string') throw new Error(`manifest invalide : ${key} doit être une chaîne`);
  }
  if (!Array.isArray(raw.commands)) throw new Error('manifest invalide : commands doit être un tableau');
  if (raw.commands.length > 50) throw new Error('manifest invalide : 50 commandes maximum par extension');
  const commands = raw.commands.map((c, i) => validateCommand(c, i));
  for (let i = 0; i < commands.length; i++) {
    if (commands.findIndex((c) => c.name === commands[i]?.name) !== i) {
      throw new Error(`manifest invalide : commande en double « ${commands[i]?.name} »`);
    }
  }
  return {
    name: raw.name.trim(),
    ...(raw.version !== undefined ? { version: raw.version as string } : {}),
    ...(raw.description !== undefined ? { description: raw.description as string } : {}),
    ...(raw.author !== undefined ? { author: raw.author as string } : {}),
    ...(raw.category !== undefined ? { category: raw.category as string } : {}),
    commands,
  };
}

/**
 * Charge les extensions declarees dans MODULES_DIR (ou apps/bot/extensions).
 * Chaque dossier contient un manifest.json decrivant ses commandes.
 * Une extension cassee n empeche jamais le bot de demarrer : elle est
 * seulement marquee en erreur, journalisee et visible dans le panneau.
 */
export function loadExtensions(logger?: WarningLogger): ExtensionLoadResult {
  const warn: WarningLogger['warn'] = logger ? (msg, meta) => logger.warn(msg, meta) : defaultWarn;
  const builtin = resolve(process.cwd(), 'apps/bot/extensions');
  const configured = resolve(process.env.MODULES_DIR || builtin);
  // MODULES_DIR=./modules désigne les modules du bot : les extensions intégrées priment sur un ancien manifeste de module.
  const modulesDir = resolve(process.cwd(), 'modules');
  const dirs = configured === builtin ? [builtin] : configured === modulesDir ? [builtin, configured] : [configured, builtin];
  const result: ExtensionLoadResult = { dir: dirs.join(' + '), extensions: [], commands: [] };
  const seen = new Set<string>();
  const seenCommands = new Set<string>();

  for (const dir of dirs) {
    if (!existsSync(dir)) continue;

    let entries: string[] = [];
    try {
      entries = readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
    } catch (err) {
      warn('Dossier d’extensions illisible', { dir, error: errorText(err) });
      continue;
    }

    for (const name of entries) {
      if (seen.has(name)) continue;
      const manifestPath = join(dir, name, 'manifest.json');
      if (!existsSync(manifestPath)) continue;
      seen.add(name);
      try {
        const parsed: unknown = JSON.parse(readFileSync(manifestPath, 'utf8'));
        const manifest = validateManifest(parsed);
        const commands: Command[] = [];
        for (const c of manifest.commands ?? []) {
          if (seenCommands.has(c.name)) {
            warn('Commande d’extension en double, ignorée', { extension: name, command: c.name });
            continue;
          }
          seenCommands.add(c.name);
          const permission = permissionOf(c.permission);
          const replyText = c.response || c.description || '';
          const replyTitle = c.title || manifest.name + (manifest.version ? ' v' + manifest.version : '');
          commands.push({
            name: c.name,
            category: manifest.category || 'Utilite',
            description: (c.description || manifest.description || manifest.name).slice(0, 100),
            permission,
            run: async (ctx) => {
              try {
                const description = responseFor(replyText)(ctx);
                return { title: replyTitle, description, v2Text: buildExtensionReplyV2Text(replyTitle, description) };
              } catch (err) {
                warn('Erreur d’exécution d’une commande d’extension', { extension: name, command: c.name, error: errorText(err) });
                const extensionErrorText = 'Cette commande d’extension a rencontré une erreur interne.';
                return { title: 'Extension en erreur', description: extensionErrorText, v2Text: buildExtensionReplyV2Text('Extension en erreur', extensionErrorText) };
              }
            },
          });
        }
        result.extensions.push({ id: name, manifest, commands: commands.length, commandNames: commands.map((command) => command.name) });
        result.commands.push(...commands);
      } catch (err) {
        const message = errorText(err);
        result.extensions.push({ id: name, manifest: { name }, commands: 0, commandNames: [], error: message });
        warn('Extension en erreur', { extension: name, error: message });
      }
    }
  }

  return result;
}
