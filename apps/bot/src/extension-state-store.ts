import { prisma } from '@nomite/database';
import type { ExtensionStateStore, PersistedExtensionSave, PersistedExtensionState } from './extension-registry';

/** Adaptateur Prisma : une ligne par (bot, serveur, extension), survit aux redémarrages Render. */
export class PrismaExtensionStateStore implements ExtensionStateStore {
  async load(botId: string, guildId: string): Promise<PersistedExtensionState[]> {
    const rows = await prisma.guildExtensionState.findMany({
      where: { botId, guildId },
      select: { extensionId: true, installed: true, enabled: true, trialUsed: true, trialStartedAt: true, trialExpiresAt: true },
    });
    return rows.map((row) => ({
      extensionId: row.extensionId,
      installed: row.installed,
      enabled: row.enabled,
      trialUsed: row.trialUsed,
      trialStartedAt: row.trialStartedAt ? row.trialStartedAt.toISOString() : null,
      trialExpiresAt: row.trialExpiresAt ? row.trialExpiresAt.toISOString() : null,
    }));
  }

  async save(botId: string, guildId: string, extensionId: string, state: PersistedExtensionSave): Promise<void> {
    const started = state.trialStartedAt ? new Date(state.trialStartedAt) : null;
    const expires = state.trialExpiresAt ? new Date(state.trialExpiresAt) : null;
    const data = {
      installed: state.installed,
      enabled: state.enabled,
      trialUsed: state.trialUsed === true,
      trialStartedAt: started,
      trialExpiresAt: expires,
    };
    await prisma.guildExtensionState.upsert({
      where: { botId_guildId_extensionId: { botId, guildId, extensionId } },
      update: data,
      create: { botId, guildId, extensionId, ...data },
    });
  }
}

/** Magasin mémoire pour les tests et les environnements sans base. */
export class MemoryExtensionStateStore implements ExtensionStateStore {
  readonly rows = new Map<string, PersistedExtensionState>();
  private key(botId: string, guildId: string, extensionId: string): string {
    return botId + ':' + guildId + ':' + extensionId;
  }
  async load(botId: string, guildId: string): Promise<PersistedExtensionState[]> {
    const prefix = botId + ':' + guildId + ':';
    return [...this.rows.entries()].filter(([key]) => key.startsWith(prefix)).map(([, row]) => ({ ...row }));
  }
  async save(botId: string, guildId: string, extensionId: string, state: PersistedExtensionSave): Promise<void> {
    this.rows.set(this.key(botId, guildId, extensionId), {
      extensionId,
      installed: state.installed,
      enabled: state.enabled,
      trialUsed: state.trialUsed === true,
      trialStartedAt: state.trialStartedAt ?? null,
      trialExpiresAt: state.trialExpiresAt ?? null,
    });
  }
}
