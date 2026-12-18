import { z } from 'zod';

const optional = z.string().optional().or(z.literal('').transform(() => undefined));

const schema = z.object({
  // Optionnel : sans token global, le service tourne en mode manager seul.
  DISCORD_TOKEN: optional,
  DISCORD_CLIENT_ID: optional,
  DEV_GUILD_ID: optional,
  DATABASE_URL: z.string().min(1),
  MODULES_DIR: z.string().default('./modules'),
  HEALTH_PORT: z.coerce.number().default(Number(process.env.PORT ?? 3000)),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  // Clé du dashboard et de l'API. Sans elle, l'API est ouverte : à définir en production.
  ADMIN_TOKEN: optional,
  // Clé de chiffrement des tokens de bots (AES-256-GCM). Obligatoire pour ajouter un bot.
  BOT_ENCRYPTION_KEY: optional,
});

export const env = schema.parse(process.env);
