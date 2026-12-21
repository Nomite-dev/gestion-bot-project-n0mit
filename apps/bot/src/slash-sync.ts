/**
 * Stratégie de synchronisation des commandes slash face aux limites Discord.
 *
 * Discord accepte au maximum 100 commandes de chat globales par application et
 * 100 commandes de serveur par serveur. Au-delà, `commands.set()` refuse le lot
 * ou le tronque. Ce module construit un plan explicite et reproductible :
 *   1. dédoublonnage par nom, le premier gagne (modules puis commandes du bot) ;
 *   2. les 100 premières commandes uniques partent en global ;
 *   3. les 100 suivantes partent en commandes de serveur, sur chaque serveur ;
 *   4. regroupe le premier lot de commandes proches en parents a sous-commandes ;
 *   5. le reste est liste dans `skipped` : la commande reste disponible en prefixe
 *      et dans l'aide, et l'appelant journalise le surplus au lieu de le perdre.
 */

import { applySlashGroups } from './slash-groups';

export const DISCORD_SLASH_GLOBAL_LIMIT = 100;
export const DISCORD_SLASH_GUILD_LIMIT = 100;

export interface SlashSyncInput {
  /** Commandes des modules chargés, prioritaires (ex. /progression). */
  moduleCommands?: readonly unknown[];
  /** Payloads des commandes natives (SLASH_JSON). */
  botCommands?: readonly unknown[];
  globalLimit?: number;
  guildLimit?: number;
}

export interface SlashSkippedCommand {
  name: string;
  reason: string;
}

export interface SlashSyncCounts {
  available: number;
  unique: number;
  duplicates: number;
  groupedSubcommands: number;
  global: number;
  perGuild: number;
  skipped: number;
}

export interface SlashSyncPlan {
  global: unknown[];
  perGuild: unknown[];
  skipped: SlashSkippedCommand[];
  counts: SlashSyncCounts;
}

function payloadName(payload: unknown, index: number): string {
  if (payload && typeof payload === 'object') {
    const name = (payload as { name?: unknown }).name;
    if (typeof name === 'string' && name.trim()) return name.trim();
  }
  return 'sans-nom-' + (index + 1);
}

function positiveLimit(value: number | undefined, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return fallback;
  return Math.floor(value);
}

export function planSlashSync(input: SlashSyncInput = {}): SlashSyncPlan {
  const globalLimit = positiveLimit(input.globalLimit, DISCORD_SLASH_GLOBAL_LIMIT);
  const guildLimit = positiveLimit(input.guildLimit, DISCORD_SLASH_GUILD_LIMIT);
  const all = [...(input.moduleCommands ?? []), ...(input.botCommands ?? [])];

  const unique: Array<{ name: string; payload: unknown }> = [];
  const seen = new Set<string>();
  let duplicates = 0;
  all.forEach((payload, index) => {
    const name = payloadName(payload, index);
    if (seen.has(name)) {
      duplicates += 1;
      return;
    }
    seen.add(name);
    unique.push({ name, payload });
  });

  const grouped = applySlashGroups(unique);
  const finalEntries = grouped.entries;
  const global = finalEntries.slice(0, globalLimit);
  const perGuild = finalEntries.slice(globalLimit, globalLimit + guildLimit);
  const overflow = finalEntries.slice(globalLimit + guildLimit);
  const reason = 'au-delà de la limite Discord (' + globalLimit + ' commandes globales + ' + guildLimit + ' par serveur) : Disponible en préfixe et dans l aide';

  return {
    global: global.map((entry) => entry.payload),
    perGuild: perGuild.map((entry) => entry.payload),
    skipped: overflow.map((entry) => ({ name: entry.name, reason })),
    counts: {
      available: all.length,
      unique: finalEntries.length,
      duplicates,
      groupedSubcommands: grouped.groupedSubcommands,
      global: global.length,
      perGuild: perGuild.length,
      skipped: overflow.length,
    },
  };
}
