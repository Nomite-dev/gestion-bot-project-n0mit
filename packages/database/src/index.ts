import { EventEmitter } from 'node:events';
import { PrismaClient } from '@prisma/client';

/**
 * Émet « created » après chaque sanction enregistrée, quel que soit l'endroit du code qui l'écrit
 * (commandes, panneau de modération, automod...). Le module « sanctions » s'en sert pour les paliers.
 */
export const sanctionEvents = new EventEmitter();

const base = new PrismaClient();

export const prisma = base.$extends({
  query: {
    sanction: {
      async create({ args, query }) {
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
