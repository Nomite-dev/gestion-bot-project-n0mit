import { z } from 'zod';
import { extensionContractSchema, type ExtensionContractV2 } from './contracts';

/** Vocabulaire fermé des capacités qu'une extension peut demander. */
export const KNOWN_EXTENSION_CAPABILITIES = ['commands', 'events', 'settings', 'webhooks', 'storage', 'tasks', 'http'] as const;
export type ExtensionCapability = (typeof KNOWN_EXTENSION_CAPABILITIES)[number];

export const EXTENSION_ACCESS_DEFAULT = Object.freeze({ effect: 'deny' as const });

export type ExtensionManifestValidation =
  | { ok: true; contract: ExtensionContractV2; errors: [] }
  | { ok: false; contract: null; errors: string[] };

/** Validation stricte d'un manifeste : schéma exact, listes uniques, vocabulaire de capacités fermé. */
export function validateExtensionManifestStrict(input: unknown): ExtensionManifestValidation {
  const parsed = extensionContractSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, contract: null, errors: parsed.error.issues.map((i) => (i.path.length ? i.path.join('.') : 'contrat') + ' : ' + i.message) };
  }
  const contract = parsed.data as ExtensionContractV2;
  const errors: string[] = [];
  contract.capabilities.forEach((cap, index) => {
    if (!(KNOWN_EXTENSION_CAPABILITIES as readonly string[]).includes(cap)) errors.push('capabilities.' + index + ' : capacité inconnue ' + cap);
  });
  if (errors.length) return { ok: false, contract: null, errors };
  return { ok: true, contract, errors: [] };
}

export interface ExtensionAccessDecision {
  allowed: boolean;
  reason: string;
}

/** Refus par défaut : une capacité doit être connue ET explicitement déclarée par l'extension. */
export function authorizeExtensionCapability(contract: Pick<ExtensionContractV2, 'capabilities'> | null | undefined, capability: string): ExtensionAccessDecision {
  if (!contract || !Array.isArray(contract.capabilities)) return { allowed: false, reason: 'contrat absent ou invalide' };
  if (!capability) return { allowed: false, reason: 'capacité demandée absente' };
  if (!(KNOWN_EXTENSION_CAPABILITIES as readonly string[]).includes(capability)) return { allowed: false, reason: 'capacité inconnue : ' + capability };
  if (!contract.capabilities.includes(capability)) return { allowed: false, reason: 'capacité non déclarée : ' + capability };
  return { allowed: true, reason: 'capacité déclarée' };
}

/** Refus par défaut : seule une permission exactement déclarée est accordée, aucun joker implicite. */
export function authorizeExtensionPermission(contract: Pick<ExtensionContractV2, 'permissions'> | null | undefined, permission: string): ExtensionAccessDecision {
  if (!contract || !Array.isArray(contract.permissions)) return { allowed: false, reason: 'contrat absent ou invalide' };
  if (!permission) return { allowed: false, reason: 'permission demandée absente' };
  if (permission.includes('*')) return { allowed: false, reason: 'joker interdit : ' + permission };
  if (!contract.permissions.includes(permission)) return { allowed: false, reason: 'permission non déclarée : ' + permission };
  return { allowed: true, reason: 'permission déclarée' };
}

export function authorizedCapabilities(contract: Pick<ExtensionContractV2, 'capabilities'> | null | undefined): ExtensionCapability[] {
  if (!contract || !Array.isArray(contract.capabilities)) return [];
  return contract.capabilities.filter((c): c is ExtensionCapability => (KNOWN_EXTENSION_CAPABILITIES as readonly string[]).includes(c));
}

export const extensionStrictManifestSchema: z.ZodType<ExtensionContractV2> = extensionContractSchema as unknown as z.ZodType<ExtensionContractV2>;
