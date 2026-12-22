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
  // Obligatoires : sans eux le panneau et le chiffrement des tokens ne sont pas sûrs.
  ADMIN_TOKEN: z.string().min(16, 'ADMIN_TOKEN : 16 caractères minimum'),
  BOT_ENCRYPTION_KEY: z.string().min(16, 'BOT_ENCRYPTION_KEY : 16 caractères minimum'),
  // Lien de deploiement Render : permet le bouton "Deployer" du tableau de bord.
  DEPLOY_HOOK_URL: optional,
  // V2-55 : webhook optionnel pour les alertes de module (jamais logge).
  MODULE_ALERT_WEBHOOK_URL: optional,
  // V2-53 : connecteurs externes désactivés par défaut en production.
  EXTERNAL_CONNECTORS_ENABLED_BY_DEFAULT: optional,
  // Integration Partenariats : opt-in par presence de la cle vhp_.
  VH_PARTNER_KEY: optional,
  VH_PARTNER_API_URL: optional,
  VH_PARTNER_POLL_WAIT: optional,
  // V2-86 : API externe de signalement blacklist (soumise a HMAC, non configuree par defaut).
  BLACKLIST_API_KEY: optional,
  BLACKLIST_API_HMAC_SECRET: optional,
});

export const env = schema.parse(process.env);
