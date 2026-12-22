import { prisma } from '@nomite/database';
import { mergeModuleSettings, moduleSettingsOrDefaults, type ModuleManifest } from '@nomite/core';
import { BoundedCache } from './cache-policy';

interface Entry {
  enabled: boolean | null;
  settings: Record<string, unknown>;
  at: number;
}

const TTL_MS = 30_000;

/**
 * Identifiant stocké en base. Avec plusieurs bots, il est préfixé par l'id du bot
 * (même convention que le reste du code : `<botId>:antiraid`).
 */
const fullId = (botId: string | undefined, m: { id: string }) => (botId ? `${botId}:${m.id}` : m.id);

/** Lecture et écriture des réglages par serveur, avec un petit cache mémoire. */
export class SettingsStore {
  private readonly cache: BoundedCache<Entry>;

  constructor(options: { name?: string; maxEntries?: number } = {}) {
    this.cache = new BoundedCache<Entry>({
      name: options.name ?? 'settings.store',
      ttlMs: TTL_MS,
      maxEntries: options.maxEntries ?? 5000,
    });
  }

  private async load(botId: string | undefined, guildId: string, m: ModuleManifest): Promise<Entry> {
    const moduleId = fullId(botId, m);
    const key = `${guildId}:${moduleId}`;
    const hit = this.cache.get(key);
    if (hit) return hit;

    const row = await prisma.moduleSettings.findUnique({
      where: { guildId_moduleId: { guildId, moduleId } },
    });
    const entry: Entry = {
      enabled: row ? row.enabled : null,
      settings: (row?.settings as Record<string, unknown>) ?? {},
      at: Date.now(),
    };
    this.cache.set(key, entry);
    return entry;
  }

  async isEnabled(botId: string | undefined, guildId: string, m: ModuleManifest): Promise<boolean> {
    const e = await this.load(botId, guildId, m);
    return e.enabled ?? m.defaultEnabled;
  }

  /** Des réglages abîmés en base ne doivent jamais faire planter un module : on retombe sur les valeurs par défaut. */
  async getSettings(botId: string | undefined, guildId: string, m: ModuleManifest): Promise<Record<string, unknown>> {
    const e = await this.load(botId, guildId, m);
    return moduleSettingsOrDefaults<Record<string, unknown>>(m, e.settings);
  }

  async setSettings(botId: string | undefined, guildId: string, m: ModuleManifest, patch: Record<string, unknown>) {
    const moduleId = fullId(botId, m);
    const current = await this.load(botId, guildId, m);
    const next = mergeModuleSettings<Record<string, unknown>>(m, current.settings, patch);
    await prisma.moduleSettings.upsert({
      where: { guildId_moduleId: { guildId, moduleId } },
      update: { settings: next as never },
      create: { guildId, moduleId, enabled: true, settings: next as never },
    });
    this.cache.delete(`${guildId}:${moduleId}`);
  }

  invalidate(guildId?: string) {
    if (!guildId) return this.cache.clear();
    for (const k of this.cache.keys()) if (k.startsWith(`${guildId}:`)) this.cache.delete(k);
  }
}
