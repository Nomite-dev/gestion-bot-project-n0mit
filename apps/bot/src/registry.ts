import type { Command } from './commands';

export interface CategoryMeta {
  name: string;
  label: string;
  emoji: string;
  order: number;
  description: string;
}

/** Ordre d affichage et libelles des familles de commandes. */
export const CATEGORIES: CategoryMeta[] = [
  { name: 'Moderation', label: 'Modération', emoji: '🛡️', order: 1, description: 'Sanctions, purges, verrouillages, mode lent' },
  { name: 'Administration', label: 'Administration', emoji: '⚙️', order: 2, description: 'Rôles, salons, permissions, préfixe' },
  { name: 'Membres', label: 'Membres', emoji: '👥', order: 3, description: 'Profils, avatars, rôles des membres' },
  { name: 'Serveur', label: 'Serveur', emoji: '🏠', order: 4, description: 'Statistiques et détails du serveur' },
  { name: 'Accueil', label: 'Accueil et départs', emoji: '👋', order: 5, description: 'Message d\'accueil, autorôle, journal' },
  { name: 'Automod', label: 'Automod et anti-spam', emoji: '🤖', order: 6, description: 'Invitations, spam, liens, mots interdits' },
  { name: 'Tickets', label: 'Tickets et assistance', emoji: '🎫', order: 7, description: 'Tickets, modmail, formulaires' },
  { name: 'Tirages', label: 'Tirages et événements', emoji: '🎉', order: 8, description: 'Giveaways et événements' },
  { name: 'Activite', label: 'Activité et classements', emoji: '📊', order: 9, description: 'Niveaux, XP, statistiques' },
  { name: 'Outils', label: 'Outils', emoji: '🧰', order: 10, description: 'Conversions, texte, calculs, références' },
  { name: 'Jeux', label: 'Jeux et fun', emoji: '🎲', order: 11, description: 'Dés, blagues, citations, défis' },
  { name: 'Owner', label: 'Propriétaire', emoji: '🔑', order: 12, description: 'Licence, plan et réglages du bot' },
];

export const CATEGORY_ALIAS: Record<string, string> = {
  Utilite: 'Outils',
  Moderation: 'Moderation',
  Administration: 'Administration',
  Jeux: 'Jeux',
  Owner: 'Owner',
};

export const CATEGORY_OF: Record<string, string> = {
  aide: 'Outils', ping: 'Outils', infos: 'Outils', uptime: 'Outils', horloge: 'Outils', calcul: 'Outils', invite: 'Outils',
  avatar: 'Membres', banniere: 'Membres', id: 'Membres', utilisateur: 'Membres', joinedat: 'Membres', userage: 'Membres', permissions: 'Membres',
  serveur: 'Serveur', serveuricone: 'Serveur', saloninfo: 'Serveur', roles: 'Serveur', roleinfo: 'Serveur', membres: 'Serveur', emojis: 'Serveur', boosts: 'Serveur',
  niveau: 'Activite', topniveau: 'Activite', stats: 'Activite', modstats: 'Activite',
  ticket: 'Tickets', close: 'Tickets',
  giveaway: 'Tirages',
  autorole: 'Accueil', bienvenue: 'Accueil',
  automod: 'Automod',
  ban: 'Moderation', kick: 'Moderation', mute: 'Moderation', unmute: 'Moderation', tempmute: 'Moderation', avertir: 'Moderation', avertissements: 'Moderation', clearwarns: 'Moderation', purge: 'Moderation', lock: 'Moderation', unlock: 'Moderation', slowmode: 'Moderation', unban: 'Moderation', banlist: 'Moderation', softban: 'Moderation',
  licence: 'Owner', roleadd: 'Administration', roledel: 'Administration', createrole: 'Administration', delrole: 'Administration', renamerole: 'Administration', rolecolor: 'Administration', rolehoist: 'Administration', rolemention: 'Administration', createchannel: 'Administration', delchannel: 'Administration', renamechannel: 'Administration', settopic: 'Administration', cacher: 'Administration', montrer: 'Administration', prefixe: 'Administration', annonce: 'Administration', say: 'Administration', embed: 'Administration', sondage: 'Administration',
};

export function categoryLabel(name: string): string {
  return CATEGORIES.find((c) => c.name === name)?.label ?? name;
}

export function categoryOrder(name: string): number {
  return CATEGORIES.find((c) => c.name === name)?.order ?? 99;
}

export interface AliasConflict {
  /** Commande qui déclare l’alias. */
  command: string;
  alias: string;
  /** Commande réelle qui possède déjà ce nom, ou autre commande qui possède l’alias. */
  owner: string;
  reason: 'commande' | 'alias';
}

export interface RegistryStats {
  total: number;
  byCategory: Array<{ name: string; label: string; count: number }>;
  duplicates: string[];
  invalid: string[];
  aliasConflicts: number;
  overSlashLimit: number;
}

export interface RegistryOptions {
  /** Journal des erreurs d'exécution ou de contrat (par défaut : console.error structuré). */
  onError?: (info: { command: string; message: string; error?: unknown }) => void;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function validCommandShape(c: unknown): c is Command {
  if (!isRecord(c)) return false;
  if (typeof c.name !== 'string' || !c.name.trim() || c.name.length > 64) return false;
  if (typeof c.description !== 'string') return false;
  if (typeof c.run !== 'function') return false;
  if (c.alias !== undefined && (!Array.isArray(c.alias) || c.alias.some((a) => typeof a !== 'string' || !a.trim()))) return false;
  if (c.permission !== undefined && typeof c.permission !== 'bigint') return false;
  return true;
}

/**
 * Registre central : une seule source de verite pour le prefixe, le slash,
 * l aide et le panneau. Index par nom pour un acces constant quelle que soit
 * la taille du catalogue. Une commande mal formée est ignorée et journalisée ;
 * une exception à l'exécution est journalisée et renvoie une réponse d'erreur
 * sans remonter jusqu'au bot.
 */
export class CommandRegistry {
  private byName = new Map<string, Command>();
  private byAlias = new Map<string, Command>();
  private list: Command[] = [];
  private onError: (info: { command: string; message: string; error?: unknown }) => void;
  readonly duplicates: string[] = [];
  readonly invalid: string[] = [];
  readonly failures: string[] = [];
  /** Alias morts ou masqués : un nom réel ou un alias plus prioritaire gagne toujours. */
  readonly aliasConflicts: AliasConflict[] = [];

  constructor(options: RegistryOptions = {}) {
    this.onError =
      options.onError ??
      ((info) => {
        console.error(JSON.stringify({ level: 'error', scope: 'registry', ...info }));
      });
  }

  private report(command: string, message: string, error?: unknown) {
    try {
      this.onError({ command, message, ...(error !== undefined ? { error: error instanceof Error ? (error.stack ?? error.message) : String(error) } : {}) });
    } catch {
      /* le journal ne doit jamais casser le registre */
    }
  }

  register(commands: Command[]): this {
    for (const raw of commands) {
      const c: unknown = raw;
      if (!validCommandShape(c)) {
        const label = isRecord(c) && typeof c.name === 'string' && c.name ? c.name : '(sans nom)';
        this.invalid.push(label);
        this.report(label, 'Commande ignorée : contrat invalide');
        continue;
      }
      const cmd = c as Command;
      if (this.byName.has(cmd.name)) {
        this.duplicates.push(cmd.name);
        this.report(cmd.name, 'Commande ignorée : nom déjà enregistré');
        continue;
      }
      const cat = CATEGORY_OF[cmd.name] ?? CATEGORY_ALIAS[cmd.category] ?? cmd.category;
      const original = cmd.run;
      const base: Command = cat === cmd.category ? cmd : { ...cmd, category: cat };
      const wrapped: Command = {
        ...base,
        run: async (ctx, target) => {
          try {
            return await original.call(base, ctx, target);
          } catch (err) {
            this.failures.push(base.name);
            this.report(base.name, 'Erreur d’exécution de la commande', err);
            return { title: 'Erreur interne', description: 'La commande a rencontré une erreur interne. Elle a été journalisée.' };
          }
        },
      };
      // Un nom réel déjà enregistré comme alias reprend toujours la priorité.
      const previousOwner = this.byAlias.get(wrapped.name);
      if (previousOwner) {
        this.byAlias.delete(wrapped.name);
        this.aliasConflicts.push({ command: previousOwner.name, alias: wrapped.name, owner: wrapped.name, reason: 'commande' });
      }
      this.byName.set(wrapped.name, wrapped);
      for (const a of wrapped.alias ?? []) {
        if (a === wrapped.name) continue;
        if (this.byName.has(a)) {
          this.aliasConflicts.push({ command: wrapped.name, alias: a, owner: a, reason: 'commande' });
          continue;
        }
        const aliasOwner = this.byAlias.get(a);
        if (aliasOwner) {
          this.aliasConflicts.push({ command: wrapped.name, alias: a, owner: aliasOwner.name, reason: 'alias' });
          continue;
        }
        this.byAlias.set(a, wrapped);
      }
      this.list.push(wrapped);
    }
    return this;
  }

  all(): Command[] {
    return this.list;
  }

  get(name: string): Command | undefined {
    return this.byName.get(name) ?? this.byAlias.get(name);
  }

  has(name: string): boolean {
    return this.byName.has(name);
  }

  byCategory(category: string): Command[] {
    return this.list.filter((c) => c.category === category);
  }

  categories(): CategoryMeta[] {
    const used = new Set(this.list.map((c) => c.category));
    return CATEGORIES.filter((c) => used.has(c.name));
  }

  visible(member: { permissions: { has: (p: bigint) => boolean } } | null): Command[] {
    return this.list.filter((c) => !c.permission || (member?.permissions.has(c.permission) ?? false));
  }

  stats(): RegistryStats {
    return {
      total: this.list.length,
      byCategory: this.categories().map((c) => ({ name: c.name, label: c.label, count: this.byCategory(c.name).length })),
      duplicates: this.duplicates,
      invalid: this.invalid,
      aliasConflicts: this.aliasConflicts.length,
      overSlashLimit: Math.max(0, this.list.length - 100),
    };
  }

  /** Payload Discord : 100 commandes globales, le reste en commandes de serveur. */
  slashPayloads(): { global: unknown[]; perGuild: unknown[] } {
    const payload = this.list.map((c) => {
      const base: Record<string, unknown> = { name: c.name, description: c.description.slice(0, 100) };
      if (c.options?.length) {
        base.options = c.options.map((o) => {
          const option: Record<string, unknown> = {
            name: o.name.slice(0, 32),
            description: o.description.slice(0, 100),
            type: o.type === 'string' ? 3 : o.type === 'integer' ? 4 : o.type === 'user' ? 6 : o.type === 'role' ? 8 : 9,
            required: Boolean(o.required),
          };
          if (o.autocomplete) option.autocomplete = true;
          return option;
        });
      }
      return base;
    });
    return { global: payload.slice(0, 100), perGuild: payload.slice(100) };
  }
}
