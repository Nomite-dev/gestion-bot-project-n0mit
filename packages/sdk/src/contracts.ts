import { z } from 'zod';

export const SDK_CONTRACT_VERSION = '2.0.0';
export const EXTENSION_API_VERSION = 1 as const;
export const OUTBOUND_WEBHOOK_VERSION = 1 as const;

export const OUTBOUND_WEBHOOK_EVENT_TYPES = [
  'bot.connected',
  'bot.disconnected',
  'guild.joined',
  'guild.left',
  'module.cut',
  'sanction.applied',
  'ticket.created',
  'ticket.closed',
  'giveaway.ended',
] as const;
export type OutboundWebhookEventType = (typeof OUTBOUND_WEBHOOK_EVENT_TYPES)[number];

export interface ExtensionContractV2 {
  id: string;
  name: string;
  version: string;
  sdkVersion: string;
  apiVersion: typeof EXTENSION_API_VERSION;
  capabilities: string[];
  webhookEvents: OutboundWebhookEventType[];
  permissions: string[];
}

export interface OutboundWebhookEventV2 {
  id: string;
  type: OutboundWebhookEventType;
  version: typeof OUTBOUND_WEBHOOK_VERSION;
  createdAt: string;
  botId: string;
  guildId: string | null;
  data: Record<string, unknown>;
  signature?: string;
}

const noDuplicate = (label: string) => (values: string[], ctx: z.RefinementCtx) => {
  const seen = new Set<string>();
  values.forEach((value, index) => {
    if (seen.has(value)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [index], message: label + ' en double : ' + value });
    seen.add(value);
  });
};

export const extensionContractSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9-]{1,31}$/),
  name: z.string().min(1).max(80),
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  sdkVersion: z.string().min(1).max(32),
  apiVersion: z.literal(EXTENSION_API_VERSION),
  capabilities: z.array(z.string().trim().regex(/^[a-z][a-z0-9-]{1,31}$/, 'capacité invalide')).max(32).default([]).superRefine(noDuplicate('capacité')),
  webhookEvents: z.array(z.enum(OUTBOUND_WEBHOOK_EVENT_TYPES)).max(OUTBOUND_WEBHOOK_EVENT_TYPES.length).default([]).superRefine(noDuplicate('événement webhook')),
  permissions: z.array(z.string().trim().regex(/^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+$/, 'permission invalide (namespace.action attendu)')).max(32).default([]).superRefine(noDuplicate('permission')),
}).strict();

export const outboundWebhookEventSchema = z.object({
  id: z.string().min(1).max(128),
  type: z.enum(OUTBOUND_WEBHOOK_EVENT_TYPES),
  version: z.literal(OUTBOUND_WEBHOOK_VERSION),
  createdAt: z.string().datetime(),
  botId: z.string().min(1).max(64),
  guildId: z.string().min(1).max(64).nullable(),
  data: z.record(z.unknown()),
  signature: z.string().min(1).max(256).optional(),
}).strict();

export function validateExtensionContract(input: unknown): { ok: boolean; errors: string[] } {
  const parsed = extensionContractSchema.safeParse(input);
  if (parsed.success) return { ok: true, errors: [] };
  return { ok: false, errors: parsed.error.issues.map((i) => (i.path.length ? i.path.join('.') : 'contrat') + ' : ' + i.message) };
}

export function freezeContract<T extends Record<string, unknown>>(value: T): Readonly<T> {
  for (const item of Object.values(value)) {
    if (item && typeof item === 'object' && !Object.isFrozen(item)) freezeContract(item as Record<string, unknown>);
  }
  return Object.freeze(value);
}

export const FROZEN_V2_INTERFACES = freezeContract({
  extensionApi: { version: EXTENSION_API_VERSION, fields: ['id', 'name', 'version', 'sdkVersion', 'apiVersion', 'capabilities', 'webhookEvents', 'permissions'] },
  outboundWebhook: { version: OUTBOUND_WEBHOOK_VERSION, events: [...OUTBOUND_WEBHOOK_EVENT_TYPES] },
});
