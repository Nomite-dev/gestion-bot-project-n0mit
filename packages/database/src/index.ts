import { EventEmitter } from 'node:events';
import { PrismaClient } from '@prisma/client';

/**
 * Émet « created » après chaque sanction enregistrée, quel que soit l'endroit du code qui l'écrit
 * (commandes, panneau de modération, automod...). Le module « sanctions » s'en sert pour les paliers.
 */
export const sanctionEvents = new EventEmitter();

const base = new PrismaClient();

/** Alloue atomiquement le prochain numéro de cas du serveur. */
async function nextCaseNumber(botId: string, guildId: string): Promise<number> {
  const counter = await (base as any).guildCaseCounter.upsert({
    where: { botId_guildId: { botId, guildId } },
    update: { nextCaseNumber: { increment: 1 } },
    create: { botId, guildId, nextCaseNumber: 2 },
    select: { nextCaseNumber: true },
  });
  return Number(counter.nextCaseNumber) - 1;
}

export const prisma = base.$extends({
  query: {
    sanction: {
      async create({ args, query }) {
        const data: any = args.data;
        if (data && data.botId && data.guildId && (data.caseNumber === undefined || data.caseNumber === null || data.caseNumber === 0)) {
          try {
            args = { ...args, data: { ...data, caseNumber: await nextCaseNumber(data.botId, data.guildId) } };
          } catch {
            // Le dossier reste enregistré même si le compteur est momentanément indisponible.
          }
        }
        const row = await query(args);
        try {
          sanctionEvents.emit('created', row);
        } catch {
          // un écouteur défaillant ne doit jamais faire échouer l'enregistrement d'une sanction
        }
        return row;
      },
    },
  },
});

export * from '@prisma/client';
