import { z } from 'zod';

const optional = z.string().optional().or(z.literal('').transform(() => undefined));

const schema = z.object({
  DISCORD_TOKEN: optional,
  DISCORD_CLIENT_ID: optional,
  DEV_GUILD_ID: optional,
  DATABASE_URL: z.string().min(1),
  MODULES_DIR: z.string().default('./modules'),
  HEALTH_PORT: z.coerce.number().default(Number(process.env.PORT ?? 3000)),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  ADMIN_TOKEN: optional,
  BOT_ENCRYPTION_KEY: optional,
  // Lien de deploiement Render : permet le bouton "Deployer" du tableau de bord.
  DEPLOY_HOOK_URL: optional,
});

export const env = schema.parse(process.env);
