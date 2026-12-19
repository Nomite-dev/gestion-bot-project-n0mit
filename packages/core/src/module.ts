import type { ChatInputCommandInteraction, Client, ClientEvents } from 'discord.js';
import { z } from 'zod';
import type { Logger } from './logger';

/** Ce que le noyau donne à chaque module à l'exécution. */
export interface ModuleContext {
  client: Client;
  logger: Logger;
  moduleId: string;
  /** Identifiant du bot qui exécute le module (plusieurs bots peuvent partager un processus). */
  botId: string;
  /** Réglages du module pour un serveur (validés par settingsSchema, valeurs par défaut incluses). */
  getSettings<T = Record<string, unknown>>(guildId: string): Promise<T>;
  /** Fusionne `patch` dans les réglages du module pour ce serveur. */
  setSettings(guildId: string, patch: Record<string, unknown>): Promise<void>;
}

export interface CommandDefinition {
  data: { name: string; toJSON(): unknown };
  execute(interaction: ChatInputCommandInteraction, ctx: ModuleContext): Promise<void>;
}

export interface EventDefinition<K extends keyof ClientEvents = keyof ClientEvents> {
  event: K;
  execute(ctx: ModuleContext, ...args: ClientEvents[K]): Promise<void> | void;
}

export interface ModuleManifest {
  id: string;
  name: string;
  version: string;
  premium: boolean;
  /** Activé par défaut sur un serveur sans réglage enregistré. */
  defaultEnabled: boolean;
  dependsOn: string[];
  permissions: string[];
  settingsSchema?: z.ZodTypeAny;
  commands: CommandDefinition[];
  events: EventDefinition[];
  /**
   * Appelé une fois par bot au chargement du module (le client existe mais n'est pas forcément connecté).
   * Sert à garder le contexte du bot ou à brancher un écouteur interne. Doit rester idempotent :
   * un bot qui redémarre rappelle setup avec un nouveau contexte.
   */
  setup?(ctx: ModuleContext): void | Promise<void>;
}

export type ModuleInput = Partial<
  Pick<ModuleManifest, 'premium' | 'defaultEnabled' | 'dependsOn' | 'permissions' | 'settingsSchema' | 'commands' | 'events' | 'setup'>
> &
  Pick<ModuleManifest, 'id' | 'name' | 'version'>;

const MODULE_ID = /^[a-z][a-z0-9-]{1,31}$/;
const VERSION = /^\d+\.\d+\.\d+$/;
/** Règle Discord pour les noms de commandes slash (minuscules, 1 à 32 caractères). */
const COMMAND_NAME = /^[-_\p{L}\p{N}]{1,32}$/u;
const PERMISSION = /^[a-z0-9_.:-]+$/i;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function errorText(err: unknown): string {
  return err instanceof Error ? (err.stack ?? err.message) : String(err);
}

/** Contrat structurel d'une commande de module : données Discord valides + exécution appelable. */
const commandSchema = z.unknown().superRefine((value, ctx) => {
  if (!isRecord(value)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'commande : objet attendu' });
    return;
  }
  const data = value.data;
  if (!isRecord(data)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['data'], message: 'data : objet Discord attendu (SlashCommandBuilder)' });
  } else {
    if (typeof data.name !== 'string' || !COMMAND_NAME.test(data.name) || data.name !== data.name.toLowerCase()) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['data', 'name'], message: 'nom de commande invalide (minuscules, chiffres, tirets, 1 à 32 caractères)' });
    }
    if (typeof data.toJSON !== 'function') {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['data', 'toJSON'], message: 'data.toJSON() manquant' });
    }
  }
  if (typeof value.execute !== 'function') {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['execute'], message: 'fonction execute manquante' });
  }
});

/** Contrat structurel d'un gestionnaire d'événement de module. */
const eventSchema = z.unknown().superRefine((value, ctx) => {
  if (!isRecord(value)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'événement : objet attendu' });
    return;
  }
  if (typeof value.event !== 'string' || value.event.trim().length === 0 || value.event.length > 64) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['event'], message: 'nom d’événement invalide' });
  }
  if (typeof value.execute !== 'function') {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['execute'], message: 'fonction execute manquante' });
  }
});

const uniqueStrings = (label: string, max: number, pattern: RegExp) =>
  z
    .array(z.string().trim().min(1).max(64).regex(pattern, `${label} : format invalide`))
    .max(max)
    .default([])
    .superRefine((values, ctx) => {
      const seen = new Set<string>();
      values.forEach((v, i) => {
        if (seen.has(v)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [i], message: `${label} en double : ${v}` });
        seen.add(v);
      });
    });

const manifestSchema = z
  .object({
    id: z.string().regex(MODULE_ID, 'id : minuscules, chiffres et tirets (2 à 32 car.)'),
    name: z.string().trim().min(1, 'name : obligatoire').max(80, 'name : 80 caractères maximum'),
    version: z.string().regex(VERSION, 'version : format x.y.z'),
    premium: z.boolean().default(false),
    defaultEnabled: z.boolean().default(true),
    dependsOn: uniqueStrings('dependsOn', 32, MODULE_ID),
    permissions: uniqueStrings('permissions', 64, PERMISSION),
    settingsSchema: z.custom<z.ZodTypeAny>((v) => v instanceof z.ZodType, 'settingsSchema : schéma Zod attendu').optional(),
    commands: z.array(commandSchema).max(100, 'commands : 100 commandes maximum par module').default([]),
    events: z.array(eventSchema).max(100, 'events : 100 gestionnaires maximum par module').default([]),
    setup: z.custom<ModuleManifest['setup']>((v) => v === undefined || typeof v === 'function', 'setup : fonction attendue').optional(),
  })
  .strict()
  .superRefine((m, ctx) => {
    if (m.dependsOn.includes(m.id)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['dependsOn'], message: 'un module ne peut pas dépendre de lui-même' });
    }
    const names = new Map<string, number>();
    m.commands.forEach((c, i) => {
      const name = isRecord(c) && isRecord(c.data) && typeof c.data.name === 'string' ? c.data.name : '';
      if (!name) return;
      if (names.has(name)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['commands', i, 'data', 'name'], message: `commande en double dans le module : ${name}` });
      else names.set(name, i);
    });
  });

/**
 * Valide et normalise le manifeste d'un module. Lève une erreur claire si le contrat est violé.
 * Les commandes, événements et setup sont enveloppés : toute exception est journalisée avec le
 * module et l'action concernés, puis relayée au gestionnaire qui isole la panne sans couper le bot.
 */
export function defineModule(input: ModuleInput): ModuleManifest {
  const parsed = manifestSchema.safeParse(input);
  if (!parsed.success) {
    const detail = parsed.error.issues.map((i) => `${i.path.join('.') || '(racine)'} : ${i.message}`).join(' ; ');
    const rawId = input && typeof input === 'object' ? (input as { id?: unknown }).id : undefined;
    throw new Error(`Manifeste de module invalide (${typeof rawId === 'string' ? rawId : '?'}) — ${detail}`);
  }
  const m = parsed.data as unknown as ModuleManifest;
  const id = m.id;

  const commands: CommandDefinition[] = m.commands.map((cmd) => ({
    ...cmd,
    execute: async (interaction, ctx) => {
      try {
        await cmd.execute(interaction, ctx);
      } catch (err) {
        ctx.logger.error('Erreur de commande de module', { module: id, command: cmd.data.name, error: errorText(err) });
        throw err;
      }
    },
  }));

  const events: EventDefinition[] = m.events.map((ev) => ({
    event: ev.event,
    execute: async (ctx, ...args) => {
      try {
        await (ev.execute as (...a: unknown[]) => unknown)(ctx, ...args);
      } catch (err) {
        ctx.logger.error('Erreur événement de module', { module: id, event: String(ev.event), error: errorText(err) });
        throw err;
      }
    },
  })) as EventDefinition[];

  const rawSetup = m.setup;
  const setup = rawSetup
    ? async (ctx: ModuleContext) => {
        try {
          await rawSetup(ctx);
        } catch (err) {
          ctx.logger.error('Erreur setup de module', { module: id, error: errorText(err) });
          throw err;
        }
      }
    : undefined;

  return { ...m, commands, events, ...(setup ? { setup } : {}) };
}
