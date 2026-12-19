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

const manifestSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9-]{1,31}$/, 'id : minuscules, chiffres et tirets (2 à 32 car.)'),
  name: z.string().min(1),
  version: z.string().regex(/^\d+\.\d+\.\d+$/, 'version : format x.y.z'),
  premium: z.boolean().default(false),
  defaultEnabled: z.boolean().default(true),
  dependsOn: z.array(z.string()).default([]),
  permissions: z.array(z.string()).default([]),
  settingsSchema: z.custom<z.ZodTypeAny>((v) => v instanceof z.ZodType).optional(),
  commands: z.array(z.any()).default([]),
  events: z.array(z.any()).default([]),
  setup: z.custom<ModuleManifest['setup']>((v) => v === undefined || typeof v === 'function').optional(),
});

/** Valide et normalise le manifeste d'un module. Lève une erreur claire s'il est invalide. */
export function defineModule(input: ModuleInput): ModuleManifest {
  const parsed = manifestSchema.safeParse(input);
  if (!parsed.success) {
    const detail = parsed.error.issues.map((i) => `${i.path.join('.')} : ${i.message}`).join(' ; ');
    throw new Error(`Manifeste de module invalide (${input?.id ?? '?'}) — ${detail}`);
  }
  return parsed.data as ModuleManifest;
}
