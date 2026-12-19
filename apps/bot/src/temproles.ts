import { prisma } from '@nomite/database';

export interface TempRole {
  guildId: string;
  userId: string;
  roleId: string;
  expiresAt: number;
  reason?: string;
}

const GLOBAL = 'global';
function moduleKey(botId: string) {
  return botId + ':temproles';
}

export async function readTempRoles(botId: string): Promise<TempRole[]> {
  try {
    const row = await (prisma as any).moduleSettings.findFirst({ where: { moduleId: moduleKey(botId) } });
    const raw = row?.settings as any;
    const items = raw && Array.isArray(raw.items) ? raw.items : [];
    return items
      .filter((it: any) => it && typeof it.guildId === 'string' && typeof it.userId === 'string' && typeof it.roleId === 'string' && typeof it.expiresAt === 'number')
      .map((it: any) => ({ guildId: it.guildId, userId: it.userId, roleId: it.roleId, expiresAt: it.expiresAt, reason: typeof it.reason === 'string' ? it.reason : undefined }))
      .slice(0, 2000);
  } catch {
    return [];
  }
}

export async function writeTempRoles(botId: string, items: TempRole[]): Promise<void> {
  const clean = items.slice(0, 2000);
  await (prisma as any).moduleSettings.upsert({
    where: { guildId_moduleId: { guildId: GLOBAL, moduleId: moduleKey(botId) } },
    update: { settings: { items: clean } as any },
    create: { guildId: GLOBAL, moduleId: moduleKey(botId), enabled: true, settings: { items: clean } as any },
  });
}

export async function addTempRole(botId: string, entry: TempRole): Promise<number> {
  const items = await readTempRoles(botId);
  items.push(entry);
  await writeTempRoles(botId, items);
  return items.filter((i) => i.expiresAt > Date.now()).length;
}
