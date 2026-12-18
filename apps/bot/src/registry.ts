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
  { name: 'Utilite', label: 'Utilitaire', emoji: '🧰', order: 1, description: 'informations, texte, calculs, membres' },
  { name: 'Moderation', label: 'Moderation', emoji: '🛡️', order: 2, description: 'bannir, expulser, muet, avertir, purger' },
  { name: 'Administration', label: 'Administration', emoji: '⚙️', order: 3, description: 'prefixe, roles, salons, accueil, tickets, tirages' },
  { name: 'Jeux', label: 'Jeux', emoji: '🎲', order: 4, description: 'des, blagues, citations, choix' },
  { name: 'Owner', label: 'Proprietaire', emoji: '🔑', order: 5, description: 'licence et reglages du bot' },
];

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
      this.byName.set(c.name, c);
      for (const a of c.alias ?? []) if (!this.byName.has(a) && !this.byAlias.has(a)) this.byAlias.set(a, c);
      this.list.push(c);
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
