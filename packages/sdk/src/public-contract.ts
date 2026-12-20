import { EXTENSION_API_VERSION, OUTBOUND_WEBHOOK_VERSION, SDK_CONTRACT_VERSION, OUTBOUND_WEBHOOK_EVENT_TYPES, freezeContract } from './contracts';
import { DEFAULT_QUARANTINE_POLICY } from './quarantine';

/** Surface publique stable du SDK à partir de la V2. Toute évolution passe par une version majeure. */
export const SDK_PUBLIC_FUNCTIONS = [
  'defineModule',
  'runIsolated',
  'validateModuleSettings',
  'parseModuleSettings',
  'moduleSettingsOrDefaults',
  'mergeModuleSettings',
  'resolveLoadOrder',
  'validateDependencies',
  'assertValidDependencies',
  'validateExtensionContract',
  'freezeContract',
  'evaluateQuarantine',
  'getSdkPublicContract',
  'assertSdkCompatibility',
] as const;

export const SDK_PUBLIC_ERRORS = ['ModuleContractError'] as const;

export const SDK_PUBLIC_SURFACE = freezeContract({
  sdkVersion: SDK_CONTRACT_VERSION,
  extensionApiVersion: EXTENSION_API_VERSION,
  outboundWebhookVersion: OUTBOUND_WEBHOOK_VERSION,
  functions: [...SDK_PUBLIC_FUNCTIONS],
  errors: [...SDK_PUBLIC_ERRORS],
  events: [...OUTBOUND_WEBHOOK_EVENT_TYPES],
  quarantinePolicy: { ...DEFAULT_QUARANTINE_POLICY, allowedEvents: [...DEFAULT_QUARANTINE_POLICY.allowedEvents] },
});

export interface SdkCompatibilityInput {
  sdkVersion: string;
  apiVersion: number;
}

export interface SdkCompatibilityResult {
  compatible: boolean;
  reason?: string;
}

/** Vérifie qu'une extension cible bien la version majeure courante du SDK et l'API d'extension. */
export function assertSdkCompatibility(input: SdkCompatibilityInput): SdkCompatibilityResult {
  if (input.apiVersion !== EXTENSION_API_VERSION) {
    return { compatible: false, reason: 'apiVersion incompatible : ' + String(input.apiVersion) };
  }
  const match = /^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(input.sdkVersion);
  if (!match) return { compatible: false, reason: 'sdkVersion invalide : format semver attendu' };
  const major = Number(match[1]);
  const hostMajor = Number(SDK_CONTRACT_VERSION.split('.')[0]);
  if (major !== hostMajor) return { compatible: false, reason: 'sdkVersion majeure incompatible : ' + input.sdkVersion };
  return { compatible: true };
}

export function getSdkPublicContract(): Readonly<typeof SDK_PUBLIC_SURFACE> {
  return SDK_PUBLIC_SURFACE;
}
