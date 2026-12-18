import { z } from 'zod';

const schema = z.object({
  DISCORD_TOKEN: z.string().min(1),
  DISCORD_CLIENT_ID: z.string().min(1),
  DEV_GUILD_ID: z.string().optional().or(z.literal('').transform(() => undefined)),
  DATABASE_URL: z.string().min(1),
  MODULES_DIR: z.string().default('./modules'),
  // Render (et la plupart des PaaS) imposent le port via PORT.
  HEALTH_PORT: z.coerce.number().default(Number(process.env.PORT ?? 3000)),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
});

export const env = schema.parse(process.env);
