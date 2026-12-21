import type { ExtensionLoadResult } from './extensions';
import { isPremiumPlan } from './licence-admin';
import { FAQ_AUTO_EXTENSION_ID, answerFaqAuto } from './faq-auto';
import { VEILLE_STATUTS_EXTENSION_ID, answerVeilleStatuts } from './veille-statuts';
import {
  ExtensionProviderGuard,
  maskProviderSecrets,
  type ExtensionProviderHealth,
  type ExtensionProviderResult,
  type ExtensionProviderStatus,
} from '../../../packages/sdk/src/extension-provider';

/** Statuts explicites d'une extension dans le registre du noyau. */
export type ExtensionRegistryStatus = 'installed_default' | 'available' | 'coming_soon' | 'invalid';

export type ExtensionSource = 'builtin' | 'manifest' | 'catalog';

export type ExtensionProviderHandler = (input: string) => unknown | Promise<unknown>;

/** Fournisseurs internes réels, exécutés derrière le garde-fou d’isolation. */
export const INTERNAL_EXTENSION_PROVIDERS: Readonly<Record<string, ExtensionProviderHandler>> = Object.freeze({
  [FAQ_AUTO_EXTENSION_ID]: (input: string) => answerFaqAuto(input),
  [VEILLE_STATUTS_EXTENSION_ID]: (input: string) => answerVeilleStatuts(input),
});

export interface ExtensionRegistryEntry {
  id: string;
  name: string;
  version?: string;
  description: string;
  status: ExtensionRegistryStatus;
  source: ExtensionSource;
  /** Vraie uniquement si l'extension est réellement chargée et utilisable. */
  installed: boolean;
  /** Vraie seulement si un handler réel existe et que le quota permet l'installation. */
  installable: boolean;
  /** Aucune extension sans handler réel ne doit être installable. */
  hasRealHandler: boolean;
  free: boolean;
  /** Les extensions par défaut gratuites comme Partenariats ne consomment pas le quota Free. */
  quotaExempt: boolean;
  commands: string[];
  error?: string;
}

export interface ExtensionCatalogSeed {
  id: string;
  name: string;
  version?: string;
  description: string;
  status: ExtensionRegistryStatus;
  source?: ExtensionSource;
  installed?: boolean;
  hasRealHandler: boolean;
  free: boolean;
  quotaExempt?: boolean;
  commands?: readonly string[];
}

export const FREE_EXTENSION_LIMIT = 1;

/** Catalogue noyau : Partenariats est installée par défaut, gratuite et hors quota. */
export const BUILTIN_EXTENSION_CATALOG: readonly ExtensionCatalogSeed[] = Object.freeze([
  {
    id: 'partenariats',
    name: 'Partenariats',
    version: '2.45.0',
    description: 'Panneau, fiches et gestion des partenariats inter-serveurs.',
    status: 'installed_default',
    source: 'builtin',
    installed: true,
    hasRealHandler: true,
    free: true,
    quotaExempt: true,
    commands: ['partenariat'],
  },
  {
    id: FAQ_AUTO_EXTENSION_ID,
    name: 'FAQ automatique',
    version: '1.0.0',
    description: 'Réponses automatiques aux questions fréquentes du serveur.',
    status: 'installed_default',
    source: 'builtin',
    installed: true,
    hasRealHandler: true,
    free: true,
    quotaExempt: true,
    commands: ['faq-auto'],
  },
  {
    id: VEILLE_STATUTS_EXTENSION_ID,
    name: 'Veille des statuts',
    version: '1.0.0',
    description: 'Surveille l’état des services internes et résume les incidents.',
    status: 'available',
    source: 'builtin',
    installed: false,
    hasRealHandler: true,
    free: true,
    quotaExempt: false,
    commands: ['veille-statuts'],
  },
  {
    id: 'annonces-planifiees',
    name: 'Annonces planifiées',
    description: 'Programmation d’annonces récurrentes dans les salons.',
    status: 'coming_soon',
    source: 'catalog',
    installed: false,
    hasRealHandler: false,
    free: false,
    quotaExempt: false,
    commands: [],
  },
  {
    id: 'sondages-avances',
    name: 'Sondages avancés',
    description: 'Sondages à choix multiples et résultats détaillés.',
    status: 'coming_soon',
    source: 'catalog',
    installed: false,
    hasRealHandler: false,
    free: false,
    quotaExempt: false,
    commands: [],
  },
  {
    id: 'pont-externe',
    name: 'Pont extensions externes',
    description: 'Connexion sécurisée des extensions externes au noyau.',
    status: 'coming_soon',
    source: 'catalog',
    installed: false,
    hasRealHandler: false,
    free: false,
    quotaExempt: false,
    commands: [],
  },
]);

export const EXTENSION_STATUS_LABELS: Record<ExtensionRegistryStatus, string> = Object.freeze({
  installed_default: 'Installée par défaut',
  available: 'Disponible',
  coming_soon: 'Bientôt disponible',
  invalid: 'Invalide',
});

export function extensionStatusLabel(status: ExtensionRegistryStatus): string {
  return EXTENSION_STATUS_LABELS[status];
}

export interface ExtensionQuotaSummary {
  premium: boolean;
  limit: number | null;
  used: number;
  remaining: number | null;
  enforced: boolean;
}

export interface ExtensionInstallDecision {
  allowed: boolean;
  code?: 'unknown' | 'invalid' | 'coming_soon' | 'no_handler' | 'quota' | 'already_installed';
  reason?: string;
}

/** Quota d'extensions installées : les extensions gratuites par défaut sont exemptées. */
export function extensionQuota(plan: string | null | undefined, entries: readonly ExtensionRegistryEntry[]): ExtensionQuotaSummary {
  const premium = isPremiumPlan(plan ?? 'free');
  const used = entries.filter((entry) => entry.installed && !entry.quotaExempt && entry.status !== 'invalid').length;
  const limit = premium ? null : FREE_EXTENSION_LIMIT;
  return {
    premium,
    limit,
    used,
    remaining: limit === null ? null : Math.max(0, limit - used),
    enforced: !premium,
  };
}

export function canInstallExtension(
  plan: string | null | undefined,
  entries: readonly ExtensionRegistryEntry[],
  extensionId: string,
): ExtensionInstallDecision {
  const entry = entries.find((candidate) => candidate.id === extensionId);
  if (!entry) return { allowed: false, code: 'unknown', reason: 'extension inconnue' };
  if (entry.status === 'invalid') return { allowed: false, code: 'invalid', reason: 'extension invalide : manifeste ou contrat en erreur' };
  if (entry.status === 'coming_soon') return { allowed: false, code: 'coming_soon', reason: 'bientôt disponible : aucune extension installable sans handler réel' };
  if (!entry.hasRealHandler) return { allowed: false, code: 'no_handler', reason: 'installation refusée : aucun handler réel' };
  if (entry.installed) return { allowed: false, code: 'already_installed', reason: 'extension déjà installée' };
  const quota = extensionQuota(plan, entries);
  if (!entry.quotaExempt && quota.enforced && quota.used >= (quota.limit ?? 0)) {
    return { allowed: false, code: 'quota', reason: 'quota d’extensions gratuit atteint : passe en Premium pour en installer davantage' };
  }
  return { allowed: true };
}

export class ExtensionRegistry {
  private readonly entries = new Map<string, ExtensionRegistryEntry>();

  constructor(loaded?: ExtensionLoadResult) {
    for (const seed of BUILTIN_EXTENSION_CATALOG) {
      const commands = [...(seed.commands ?? [])];
      this.entries.set(seed.id, {
        id: seed.id,
        name: seed.name,
        ...(seed.version ? { version: seed.version } : {}),
        description: seed.description,
        status: seed.status,
        source: seed.source ?? 'catalog',
        installed: seed.installed ?? seed.status === 'installed_default',
        installable: seed.status === 'available' && seed.hasRealHandler,
        hasRealHandler: seed.hasRealHandler,
        free: seed.free,
        quotaExempt: seed.quotaExempt ?? false,
        commands,
      });
    }

    for (const extension of loaded?.extensions ?? []) {
      if (extension.error) {
        this.entries.set(extension.id, {
          id: extension.id,
          name: extension.manifest?.name || extension.id,
          ...(extension.manifest?.version ? { version: extension.manifest.version } : {}),
          description: extension.manifest?.description || 'Extension illisible ou invalide.',
          status: 'invalid',
          source: 'manifest',
          installed: false,
          installable: false,
          hasRealHandler: false,
          free: false,
          quotaExempt: false,
          commands: [],
          error: maskProviderSecrets(extension.error),
        });
        continue;
      }
      const commandNames = (extension.commandNames ?? (extension.commands ? [] : [])).filter((name) => !this.commandOwner(name));
      const existing = this.entries.get(extension.id);
      if (existing && existing.source === 'builtin') {
        existing.commands = Array.from(new Set([...existing.commands, ...commandNames]));
        if (extension.manifest.version) existing.version = extension.manifest.version;
        continue;
      }
      this.entries.set(extension.id, {
        id: extension.id,
        name: extension.manifest.name || extension.id,
        ...(extension.manifest.version ? { version: extension.manifest.version } : {}),
        description: extension.manifest.description || 'Extension chargée depuis un manifeste.',
        status: 'installed_default',
        source: 'manifest',
        installed: true,
        installable: false,
        hasRealHandler: true,
        free: true,
        quotaExempt: true,
        commands: commandNames,
      });
    }
  }

  private commandOwner(commandName: string): string | undefined {
    for (const entry of this.entries.values()) {
      if (entry.status !== 'invalid' && entry.commands.includes(commandName)) return entry.id;
    }
    return undefined;
  }

  list(): ExtensionRegistryEntry[] {
    return [...this.entries.values()].map((entry) => ({ ...entry, commands: [...entry.commands] }));
  }

  get(id: string): ExtensionRegistryEntry | undefined {
    const entry = this.entries.get(id);
    return entry ? { ...entry, commands: [...entry.commands] } : undefined;
  }

  ownerOfCommand(commandName: string): string | undefined {
    return this.commandOwner(commandName);
  }

  statusCounts(): Record<ExtensionRegistryStatus, number> {
    const counts: Record<ExtensionRegistryStatus, number> = { installed_default: 0, available: 0, coming_soon: 0, invalid: 0 };
    for (const entry of this.entries.values()) counts[entry.status] += 1;
    return counts;
  }

  /** Installe une extension disponible ayant un vrai handler (le quota est vérifié par le runtime). */
  install(id: string): boolean {
    const entry = this.entries.get(id);
    if (!entry || entry.installed || !entry.hasRealHandler || entry.status !== 'available') return false;
    entry.installed = true;
    entry.status = 'installed_default';
    entry.installable = false;
    return true;
  }

  /** Retire une extension disponible installée à la demande (les extensions par défaut restent intactes). */
  uninstall(id: string): boolean {
    const entry = this.entries.get(id);
    const seed = BUILTIN_EXTENSION_CATALOG.find((candidate) => candidate.id === id);
    if (!entry || !entry.installed || !seed || seed.status !== 'available') return false;
    entry.installed = false;
    entry.status = 'available';
    entry.installable = entry.hasRealHandler;
    return true;
  }
}

export type ExtensionHealthStatus = 'healthy' | 'disabled' | 'provider_error' | 'unavailable' | 'invalid';

export interface ExtensionHealthView {
  status: ExtensionHealthStatus;
  label: string;
  active: boolean;
  isolated: boolean;
  failures: number;
  totalCalls: number;
  totalFailures: number;
  lastError?: string;
  circuitOpenUntil?: number;
}

export interface ExtensionRuntimeEntry extends ExtensionRegistryEntry {
  active: boolean;
  quotaExempt: boolean;
  health: ExtensionHealthView;
}

export interface ExtensionHelpItem {
  id: string;
  name: string;
  badge: string;
  status: ExtensionRegistryStatus;
  active: boolean;
  healthLabel: string;
  error?: string;
}

export interface ExtensionRegistryLike {
  list(): ExtensionRegistryEntry[];
  get(id: string): ExtensionRegistryEntry | undefined;
  ownerOfCommand(commandName: string): string | undefined;
  statusCounts(): Record<ExtensionRegistryStatus, number>;
  install?(id: string): boolean;
  uninstall?(id: string): boolean;
}

/**
 * Contrôleur d'exécution des extensions installées : activation/désactivation,
 * santé, isolement sans crash et filtrage des commandes visibles dans l'aide.
 */
export class ExtensionRuntime {
  readonly registry: ExtensionRegistryLike;
  private readonly guard: ExtensionProviderGuard;
  private readonly logger?: { warn: (msg: string, meta?: unknown) => void };
  private readonly providers = new Map<string, ExtensionProviderHandler>();

  constructor(options: { registry?: ExtensionRegistryLike; guard?: ExtensionProviderGuard; logger?: { warn: (msg: string, meta?: unknown) => void }; providers?: Record<string, ExtensionProviderHandler> } = {}) {
    this.registry = options.registry ?? new ExtensionRegistry();
    this.guard = options.guard ?? new ExtensionProviderGuard();
    this.logger = options.logger;
    for (const [id, handler] of Object.entries(INTERNAL_EXTENSION_PROVIDERS)) this.providers.set(id, handler);
    if (options.providers) {
      for (const [id, handler] of Object.entries(options.providers)) this.providers.set(id, handler);
    }
  }

  ownerOf(commandName: string): string | undefined {
    return this.registry.ownerOfCommand(commandName);
  }

  private providerHealth(id: string): ExtensionProviderHealth {
    return this.guard.health(id);
  }

  health(id: string): ExtensionHealthView {
    const entry = this.registry.get(id);
    const provider = this.providerHealth(id);
    if (!entry) return { status: 'invalid', label: 'Inconnue', active: false, isolated: true, failures: provider.failures, totalCalls: provider.totalCalls, totalFailures: provider.totalFailures };
    if (entry.status === 'invalid') return { status: 'invalid', label: 'Invalide', active: false, isolated: true, failures: 0, totalCalls: 0, totalFailures: 0, ...(entry.error ? { lastError: entry.error } : {}) };
    if (entry.status === 'coming_soon' || !entry.installed) return { status: 'unavailable', label: extensionStatusLabel(entry.status), active: false, isolated: true, failures: 0, totalCalls: 0, totalFailures: 0 };
    if (provider.status === 'disabled') return { status: 'disabled', label: 'Désactivée', active: false, isolated: true, failures: provider.failures, totalCalls: provider.totalCalls, totalFailures: provider.totalFailures, ...(provider.disabledReason ? { lastError: provider.disabledReason } : {}) };
    const failed = provider.status === 'cooldown' || provider.lastStatus === 'provider_error' || provider.lastStatus === 'timeout' || provider.lastStatus === 'circuit_open';
    if (failed) {
      const isolated = provider.status === 'cooldown';
      return {
        status: 'provider_error',
        label: isolated ? 'Erreur fournisseur · isolée' : 'Erreur fournisseur',
        active: !isolated,
        isolated,
        failures: provider.failures,
        totalCalls: provider.totalCalls,
        totalFailures: provider.totalFailures,
        ...(provider.lastError ? { lastError: provider.lastError } : {}),
        ...(provider.circuitOpenUntil !== undefined ? { circuitOpenUntil: provider.circuitOpenUntil } : {}),
      };
    }
    return { status: 'healthy', label: 'Saine', active: true, isolated: false, failures: provider.failures, totalCalls: provider.totalCalls, totalFailures: provider.totalFailures };
  }

  isActive(id: string): boolean {
    const entry = this.registry.get(id);
    if (!entry || !entry.installed || !entry.hasRealHandler) return false;
    return this.health(id).active;
  }

  isCommandActive(commandName: string): boolean {
    const owner = this.ownerOf(commandName);
    if (!owner) return true;
    return this.isActive(owner);
  }

  snapshot(): ExtensionRuntimeEntry[] {
    return this.registry.list().map((entry) => {
      const health = this.health(entry.id);
      return { ...entry, active: health.active, quotaExempt: entry.quotaExempt, health };
    });
  }

  quota(plan: string | null | undefined): ExtensionQuotaSummary {
    return extensionQuota(plan, this.registry.list());
  }

  canInstall(plan: string | null | undefined, id: string): ExtensionInstallDecision {
    return canInstallExtension(plan, this.registry.list(), id);
  }

  isInstalled(id: string): boolean {
    return Boolean(this.registry.get(id)?.installed);
  }

  /** Installe une extension disponible en respectant le quota Free (1) ou Premium (illimité). */
  install(plan: string | null | undefined, id: string): { ok: boolean; code?: string; message: string; entry?: ExtensionRuntimeEntry } {
    const entry = this.registry.get(id);
    if (!entry) return { ok: false, code: 'unknown', message: 'Extension inconnue : ' + id };
    const decision = this.canInstall(plan, id);
    if (!decision.allowed) {
      const messages: Record<string, string> = {
        quota: 'Quota d’extensions gratuit atteint : passe en Premium pour installer davantage d’extensions.',
        already_installed: entry.name + ' est déjà installée.',
        unknown: 'Extension inconnue : ' + id,
        invalid: 'Extension invalide : impossible à installer.',
        coming_soon: 'Extension indisponible : aucun handler réel.',
        no_handler: 'Extension indisponible : aucun handler réel.',
      };
      return { ok: false, ...(decision.code ? { code: decision.code } : {}), message: messages[decision.code ?? 'unknown'] ?? decision.reason ?? 'Installation refusée.' };
    }
    const install = this.registry.install;
    if (!install || !install.call(this.registry, id)) {
      return { ok: false, code: 'unavailable', message: 'Installation impossible pour cette extension.' };
    }
    const health = this.health(id);
    const refreshed = this.snapshot().find((item) => item.id === id);
    this.logger?.warn('Extension installée', { extension: id, health: health.status });
    return { ok: true, message: entry.name + ' installée.', ...(refreshed ? { entry: refreshed } : {}) };
  }

  uninstall(id: string): { ok: boolean; message: string } {
    const entry = this.registry.get(id);
    if (!entry) return { ok: false, message: 'Extension inconnue : ' + id };
    const uninstall = this.registry.uninstall;
    if (!uninstall || !uninstall.call(this.registry, id)) {
      return { ok: false, message: 'Extension non désinstallable ou introuvable.' };
    }
    return { ok: true, message: entry.name + ' désinstallée.' };
  }

  setEnabled(id: string, enabled: boolean): { ok: boolean; message: string; entry?: ExtensionRuntimeEntry } {
    const entry = this.registry.get(id);
    if (!entry) return { ok: false, message: 'Extension inconnue : ' + id };
    if (entry.status === 'invalid') return { ok: false, message: 'Extension invalide : ' + (entry.error || 'manifeste en erreur') };
    if (entry.status === 'coming_soon' || !entry.installed || !entry.hasRealHandler) {
      return { ok: false, message: 'Bientôt disponible : cette extension n’est pas installable tant qu’elle n’a pas de handler réel.' };
    }
    if (enabled) this.guard.enable(id);
    else this.guard.disable(id, 'désactivée depuis le panneau manager');
    const health = this.health(id);
    const refreshed = this.snapshot().find((item) => item.id === id);
    this.logger?.warn(enabled ? 'Extension activée' : 'Extension désactivée', { extension: id, health: health.status });
    return { ok: true, message: entry.name + (enabled ? ' activée.' : ' désactivée.'), ...(refreshed ? { entry: refreshed } : {}) };
  }

  isolate(id: string, reason: string = 'isolement manuel'): { ok: boolean; message: string } {
    const entry = this.registry.get(id);
    if (!entry || !entry.installed) return { ok: false, message: 'Extension installée introuvable.' };
    this.guard.disable(id, reason);
    this.logger?.warn('Extension isolée', { extension: id, reason: maskProviderSecrets(reason) });
    return { ok: true, message: entry.name + ' isolée sans interrompre le bot.' };
  }

  registerProvider(id: string, handler: ExtensionProviderHandler): void {
    this.providers.set(id, handler);
  }

  hasProvider(id: string): boolean {
    return this.providers.has(id);
  }

  /** Exécute le handler réel d’une extension interne via timeout + disjoncteur + masquage. */
  async runExtension<T = unknown>(id: string, input: string): Promise<ExtensionProviderResult<T>> {
    const startedAt = Date.now();
    const entry = this.registry.get(id);
    if (!entry || !entry.installed || !entry.hasRealHandler || entry.status === 'invalid') {
      return { ok: false, status: 'disabled', error: 'Extension indisponible.', durationMs: Date.now() - startedAt };
    }
    const current = this.health(id);
    if (current.status === 'disabled') return { ok: false, status: 'disabled', error: 'Extension désactivée.', durationMs: Date.now() - startedAt };
    if (current.isolated) return { ok: false, status: 'circuit_open', error: 'Extension momentanément isolée après une erreur.', durationMs: Date.now() - startedAt };
    const handler = this.providers.get(id);
    if (!handler) return { ok: false, status: 'provider_error', error: 'Aucun handler réel enregistré pour cette extension.', durationMs: Date.now() - startedAt };
    const result = await this.guard.invoke<T>(id, async () => (await handler(input)) as T);
    if (!result.ok) {
      this.logger?.warn('Erreur d’extension isolée', { extension: id, status: result.status, error: result.error });
    }
    return result;
  }

  async runCommand<T>(commandName: string, task: () => T | Promise<T>): Promise<ExtensionProviderResult<T>> {
    const startedAt = Date.now();
    const owner = this.ownerOf(commandName);
    if (!owner) {
      try {
        const value = await task();
        return { ok: true, status: 'ok', value: value as T, durationMs: Date.now() - startedAt };
      } catch (error) {
        return { ok: false, status: 'provider_error', error: maskProviderSecrets(error), durationMs: Date.now() - startedAt };
      }
    }
    const entry = this.registry.get(owner);
    if (!entry || !entry.installed || !entry.hasRealHandler || entry.status === 'invalid') {
      return { ok: false, status: 'disabled', error: 'Extension indisponible.', durationMs: Date.now() - startedAt };
    }
    const current = this.health(owner);
    if (current.status === 'disabled') return { ok: false, status: 'disabled', error: 'Extension désactivée.', durationMs: Date.now() - startedAt };
    if (current.isolated) return { ok: false, status: 'circuit_open', error: 'Extension momentanément isolée après une erreur.', durationMs: Date.now() - startedAt };
    const result = await this.guard.invoke(owner, task);
    if (!result.ok) {
      this.logger?.warn('Erreur d’extension isolée', { extension: owner, command: commandName, status: result.status, error: result.error });
    }
    return result;
  }

  helpItems(): ExtensionHelpItem[] {
    return this.snapshot().map((entry) => ({
      id: entry.id,
      name: entry.name,
      badge: extensionStatusLabel(entry.status),
      status: entry.status,
      active: entry.active,
      healthLabel: entry.health.label,
      ...(entry.error ? { error: entry.error } : entry.health.lastError && entry.health.status === 'provider_error' ? { error: entry.health.lastError } : {}),
    }));
  }
}

export function createExtensionRuntime(loaded?: ExtensionLoadResult, logger?: { warn: (msg: string, meta?: unknown) => void }): ExtensionRuntime {
  return new ExtensionRuntime({ registry: new ExtensionRegistry(loaded), ...(logger ? { logger } : {}) });
}

export function describeExtensionStatus(entry: Pick<ExtensionRegistryEntry, 'status' | 'free' | 'quotaExempt'>): string {
  if (entry.status === 'installed_default') return entry.free ? (entry.quotaExempt ? 'Gratuite · hors quota Free' : 'Gratuite') : 'Installée par défaut';
  return extensionStatusLabel(entry.status);
}

export type { ExtensionProviderStatus };
