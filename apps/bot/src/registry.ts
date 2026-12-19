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

export interface RegistryStats {
  total: number;
  byCategory: Array<{ name: string; label: string; count: number }>;
  duplicates: string[];
  overSlashLimit: number;
}

/**
 * Registre central : une seule source de verite pour le prefixe, le slash,
 * l aide et le panneau. Index par nom pour un acces constant quelle que soit
 * la taille du catalogue.
 */
export class CommandRegistry {
  private byName = new Map<string, Command>();
  private byAlias = new Map<string, Command>();
  private list: Command[] = [];
  readonly duplicates: string[] = [];

  register(commands: Command[]): this {
    for (const c of commands) {
      if (this.byName.has(c.name)) {
        this.duplicates.push(c.name);
        continue;
      }
      const cat = CATEGORY_OF[c.name] ?? CATEGORY_ALIAS[c.category] ?? c.category;
      const cmd = cat === c.category ? c : { ...c, category: cat };
      this.byName.set(cmd.name, cmd);
      for (const a of cmd.alias ?? []) if (!this.byName.has(a) && !this.byAlias.has(a)) this.byAlias.set(a, cmd);
      this.list.push(cmd);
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
      overSlashLimit: Math.max(0, this.list.length - 100),
    };
  }

  /** Payload Discord : 100 commandes globales, le reste en commandes de serveur. */
  slashPayloads(): { global: unknown[]; perGuild: unknown[] } {
    const payload = this.list.map((c) => {
      const base: Record<string, unknown> = { name: c.name, description: c.description.slice(0, 100) };
      if (c.options?.length) {
        base.options = c.options.map((o) => ({
          name: o.name.slice(0, 32),
          description: o.description.slice(0, 100),
          type: o.type === 'string' ? 3 : o.type === 'integer' ? 4 : o.type === 'user' ? 6 : o.type === 'role' ? 8 : 9,
          required: Boolean(o.required),
        }));
      }
      return base;
    });
    return { global: payload.slice(0, 100), perGuild: payload.slice(100) };
  }
}
