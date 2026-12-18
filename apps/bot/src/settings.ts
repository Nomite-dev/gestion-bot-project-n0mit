import { prisma } from '@nomite/database';
import type { ModuleManifest } from '@nomite/core';

interface Entry {
  enabled: boolean | null;
  settings: Record<string, unknown>;
  at: number;
}

const TTL_MS = 30_000;

/** Lecture des réglages par serveur avec un petit cache mémoire. */
export class SettingsStore {
  private cache = new Map<string, Entry>();

  private async load(guildId: string, moduleId: string): Promise<Entry> {
    const key = `${guildId}:${moduleId}`;
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < TTL_MS) return hit;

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

  async isEnabled(guildId: string, m: ModuleManifest): Promise<boolean> {
    const e = await this.load(guildId, m.id);
    return e.enabled ?? m.defaultEnabled;
  }

  async getSettings(guildId: string, m: ModuleManifest): Promise<Record<string, unknown>> {
    const e = await this.load(guildId, m.id);
    return m.settingsSchema ? (m.settingsSchema.parse(e.settings) as Record<string, unknown>) : e.settings;
  }

  invalidate(guildId?: string) {
    if (!guildId) return this.cache.clear();
    for (const k of this.cache.keys()) if (k.startsWith(`${guildId}:`)) this.cache.delete(k);
  }
}
