import type { ExtensionLoadResult } from './extensions';
import { isPremiumPlan } from './licence-admin';
import { BLACKLIST_EXTENSION_ID, blacklistExtensionAnswer } from '@nomite/core';
import { BoundedCache } from './cache-policy';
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
  [BLACKLIST_EXTENSION_ID]: (input: string) => blacklistExtensionAnswer(input),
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
    id: BLACKLIST_EXTENSION_ID,
    name: 'Blacklist n0mit API',
    version: '1.0.0',
    description: 'Extension recommandee a l arrivee : documentation partageable et cadre de signalement partenaires, desactivable a tout moment.',
    status: 'installed_default',
    source: 'builtin',
    installed: true,
    hasRealHandler: true,
    free: true,
    quotaExempt: true,
    commands: [],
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
  /** Déclarée au manager mais pas encore autorisée : aucune exécution possible. */
  declared: boolean;
  /** Autorisation manager explicite : requise pour activer ou exécuter une extension installée à la demande. */
  authorized: boolean;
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

/** État persistant d'installation/activation propre à un serveur (bot + guilde). */
export interface ExtensionScope {
  botId: string;
  guildId: string;
}

export interface PersistedExtensionState {
  extensionId: string;
  installed: boolean;
  enabled: boolean;
  /** Essai unique par extension et serveur (7 jours par défaut). */
  trialUsed?: boolean;
  trialStartedAt?: string | null;
  trialExpiresAt?: string | null;
}

export interface PersistedExtensionSave {
  installed: boolean;
  enabled: boolean;
  trialUsed?: boolean;
  trialStartedAt?: string | null;
  trialExpiresAt?: string | null;
}

export const EXTENSION_TRIAL_DAYS = 7;
export const EXTENSION_TRIAL_MS = EXTENSION_TRIAL_DAYS * 24 * 60 * 60 * 1000;

/** Magasin injectable : Prisma en production, mémoire/Fake dans les tests. */
export interface ExtensionStateStore {
  load(botId: string, guildId: string): Promise<PersistedExtensionState[]>;
  save(botId: string, guildId: string, extensionId: string, state: PersistedExtensionSave): Promise<void>;
}

interface GuildExtensionState {
  installed: Record<string, boolean>;
  enabled: Record<string, boolean>;
  declared: Record<string, boolean>;
  authorized: Record<string, boolean>;
  trialUsed: Record<string, boolean>;
  trialStartedAt: Record<string, number | null>;
  trialExpiresAt: Record<string, number | null>;
}

/**
 * Contrôleur d'exécution des extensions installées : activation/désactivation,
 * santé, isolement sans crash et filtrage des commandes visibles dans l'aide.
 * L'état par serveur est superposé au registre de base et persisté via le magasin injecté.
 */
export class ExtensionRuntime {
  readonly registry: ExtensionRegistryLike;
  private readonly guard: ExtensionProviderGuard;
  private readonly logger?: { warn: (msg: string, meta?: unknown) => void };
  private readonly providers = new Map<string, ExtensionProviderHandler>();
  private readonly stateStore?: ExtensionStateStore;
  private readonly guildStates: BoundedCache<GuildExtensionState>;
  private readonly guildLoadedAt: BoundedCache<number>;
  private readonly pendingPersists = new Set<Promise<void>>();
  private readonly now: () => number;

  constructor(options: { registry?: ExtensionRegistryLike; guard?: ExtensionProviderGuard; logger?: { warn: (msg: string, meta?: unknown) => void }; providers?: Record<string, ExtensionProviderHandler>; stateStore?: ExtensionStateStore; now?: () => number } = {}) {
    this.registry = options.registry ?? new ExtensionRegistry();
    this.guard = options.guard ?? new ExtensionProviderGuard();
    this.logger = options.logger;
    this.stateStore = options.stateStore;
    this.now = options.now ?? (() => Date.now());
    this.guildStates = new BoundedCache<GuildExtensionState>({
      name: 'extensions.guildStates',
      ttlMs: 30 * 60_000,
      maxEntries: 5000,
      now: this.now,
    });
    this.guildLoadedAt = new BoundedCache<number>({
      name: 'extensions.guildLoadedAt',
      ttlMs: 10_000,
      maxEntries: 5000,
      now: this.now,
    });
    for (const [id, handler] of Object.entries(INTERNAL_EXTENSION_PROVIDERS)) this.providers.set(id, handler);
    if (options.providers) {
      for (const [id, handler] of Object.entries(options.providers)) this.providers.set(id, handler);
    }
  }

  ownerOf(commandName: string): string | undefined {
    return this.registry.ownerOfCommand(commandName);
  }

  private scopeKey(scope: ExtensionScope): string {
    return scope.botId + ':' + scope.guildId;
  }

  private guardKey(id: string, scope?: ExtensionScope): string {
    return scope ? this.scopeKey(scope) + ':' + id : id;
  }

  private providerHealth(id: string, scope?: ExtensionScope): ExtensionProviderHealth {
    return this.guard.health(this.guardKey(id, scope));
  }

  /** Vue effective d'une extension pour un serveur, sans muter le catalogue de base. */
  private effectiveEntry(id: string, scope?: ExtensionScope): ExtensionRegistryEntry | undefined {
    const entry = this.registry.get(id);
    if (!entry || !scope) return entry;
    const state = this.guildStates.get(this.scopeKey(scope));
    if (!state) return entry;
    if (entry.status === 'available' && state.installed[id] === true) {
      const trialExpiresAt = state.trialExpiresAt[id];
      if (typeof trialExpiresAt === 'number' && trialExpiresAt <= this.now()) return entry;
      return { ...entry, installed: true, status: 'installed_default', installable: false };
    }
    // Une extension installée par défaut reste toujours installée pour chaque serveur.
    if (entry.status === 'installed_default' && state.installed[id] === false) return { ...entry, installed: true };
    return entry;
  }

  private effectiveList(scope?: ExtensionScope): ExtensionRegistryEntry[] {
    if (!scope) return this.registry.list();
    return this.registry.list().map((entry) => this.effectiveEntry(entry.id, scope) ?? entry);
  }

  private ensureGuildState(scope: ExtensionScope): GuildExtensionState {
    const key = this.scopeKey(scope);
    let state = this.guildStates.get(key);
    if (!state) {
      state = { installed: {}, enabled: {}, declared: {}, authorized: {}, trialUsed: {}, trialStartedAt: {}, trialExpiresAt: {} };
      this.guildStates.set(key, state);
    }
    return state;
  }

  private enqueuePersist(scope: ExtensionScope, id: string): void {
    const store = this.stateStore;
    if (!store) return;
    const entry = this.effectiveEntry(id, scope);
    const state = this.guildStates.get(this.scopeKey(scope));
    if (!entry || !state) return;
    const enabled = state.enabled[id] ?? (this.providerHealth(id, scope).status !== 'disabled');
    const startedAt = state.trialStartedAt[id];
    const expiresAt = state.trialExpiresAt[id];
    let task: Promise<void>;
    task = store
      .save(scope.botId, scope.guildId, id, {
        installed: Boolean(entry.installed),
        enabled,
        trialUsed: Boolean(state.trialUsed[id]),
        trialStartedAt: typeof startedAt === 'number' ? new Date(startedAt).toISOString() : null,
        trialExpiresAt: typeof expiresAt === 'number' ? new Date(expiresAt).toISOString() : null,
      })
      .catch((error) => {
        this.logger?.warn('Persistance extension en échec', { extension: id, error: maskProviderSecrets(error) });
      })
      .then(() => {
        this.pendingPersists.delete(task);
      });
    this.pendingPersists.add(task);
  }

  /** Charge l'état persisté d'un serveur (cache court 10 s pour éviter une lecture par message). */
  async loadGuild(botId: string, guildId: string, force = false): Promise<void> {
    const key = botId + ':' + guildId;
    const at = this.guildLoadedAt.get(key);
    if (!force && at !== undefined) return;
    const scope: ExtensionScope = { botId, guildId };
    if (!this.stateStore) {
      this.guildLoadedAt.set(key, this.now());
      return;
    }
    try {
      const rows = await this.stateStore.load(botId, guildId);
      const state: GuildExtensionState = { installed: {}, enabled: {}, declared: {}, authorized: {}, trialUsed: {}, trialStartedAt: {}, trialExpiresAt: {} };
      for (const row of rows) {
        state.installed[row.extensionId] = row.installed;
        state.enabled[row.extensionId] = row.enabled;
        state.authorized[row.extensionId] = row.installed;
        state.trialUsed[row.extensionId] = row.trialUsed === true;
        const started = row.trialStartedAt ? Date.parse(row.trialStartedAt) : NaN;
        const expires = row.trialExpiresAt ? Date.parse(row.trialExpiresAt) : NaN;
        state.trialStartedAt[row.extensionId] = Number.isFinite(started) ? started : null;
        state.trialExpiresAt[row.extensionId] = Number.isFinite(expires) ? expires : null;
        const gkey = this.guardKey(row.extensionId, scope);
        const health = this.guard.health(gkey);
        if (!row.enabled && health.status !== 'disabled') this.guard.disable(gkey, 'désactivée depuis le panneau manager');
        else if (row.enabled && health.status === 'disabled') this.guard.enable(gkey);
      }
      this.guildStates.set(key, state, this.now());
      this.guildLoadedAt.set(key, this.now(), this.now());
    } catch (error) {
      this.logger?.warn('Chargement des extensions du serveur en échec', { botId, guildId, error: maskProviderSecrets(error) });
    }
  }

  /** Attend les écritures d'état en cours avant de répondre sur un changement d'extension. */
  async flush(): Promise<void> {
    while (this.pendingPersists.size) await Promise.all([...this.pendingPersists]);
  }

  health(id: string, scope?: ExtensionScope): ExtensionHealthView {
    const entry = this.effectiveEntry(id, scope);
    const provider = this.providerHealth(id, scope);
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

  isActive(id: string, scope?: ExtensionScope): boolean {
    const entry = this.effectiveEntry(id, scope);
    if (!entry || !entry.installed || !entry.hasRealHandler) return false;
    return this.health(id, scope).active;
  }

  isCommandActive(commandName: string, scope?: ExtensionScope): boolean {
    const owner = this.ownerOf(commandName);
    if (!owner) return true;
    return this.isActive(owner, scope);
  }

  snapshot(scope?: ExtensionScope): ExtensionRuntimeEntry[] {
    const key = scope ? this.scopeKey(scope) : undefined;
    const state = key ? this.guildStates.get(key) : undefined;
    return this.effectiveList(scope).map((entry) => {
      const declared = Boolean(state?.declared[entry.id]);
      const authorized = entry.status === 'installed_default' ? entry.installed : state ? state.authorized[entry.id] === true : entry.installed;
      let health = this.health(entry.id, scope);
      if (declared && !authorized) health = { status: 'disabled', label: 'À autoriser', active: false, isolated: true, failures: 0, totalCalls: 0, totalFailures: 0 };
      return { ...entry, installed: authorized || entry.installed, declared, authorized, active: authorized && health.active, quotaExempt: entry.quotaExempt, health };
    });
  }

  quota(plan: string | null | undefined, scope?: ExtensionScope): ExtensionQuotaSummary {
    return extensionQuota(plan, this.effectiveList(scope));
  }

  canInstall(plan: string | null | undefined, id: string, scope?: ExtensionScope): ExtensionInstallDecision {
    return canInstallExtension(plan, this.effectiveList(scope), id);
  }

  isInstalled(id: string, scope?: ExtensionScope): boolean {
    return Boolean(this.effectiveEntry(id, scope)?.installed);
  }

  /** Installe une extension disponible en respectant le quota Free (1) ou Premium (illimité). */
  install(plan: string | null | undefined, id: string, scope?: ExtensionScope): { ok: boolean; code?: string; message: string; entry?: ExtensionRuntimeEntry } {
    const entry = this.registry.get(id);
    if (!entry) return { ok: false, code: 'unknown', message: 'Extension inconnue : ' + id };
    const decision = this.canInstall(plan, id, scope);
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
    if (scope) {
      const state = this.ensureGuildState(scope);
      state.installed[id] = true;
      state.authorized[id] = true;
      state.declared[id] = true;
      state.enabled[id] = true;
      this.guard.enable(this.guardKey(id, scope));
      state.trialExpiresAt[id] = null;
      this.enqueuePersist(scope, id);
      const health = this.health(id, scope);
      const refreshed = this.snapshot(scope).find((item) => item.id === id);
      this.logger?.warn('Extension installée', { extension: id, guildId: scope.guildId, health: health.status });
      return { ok: true, message: entry.name + ' installée.', ...(refreshed ? { entry: refreshed } : {}) };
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

  /** Essai temporaire : 7 jours, un seul essai par extension et par serveur, quota respecté. */
  startTrial(plan: string | null | undefined, id: string, scope?: ExtensionScope): { ok: boolean; code?: string; message: string; expiresAt?: string; entry?: ExtensionRuntimeEntry } {
    if (!scope) return { ok: false, code: 'scope_required', message: 'Essai indisponible hors serveur.' };
    const base = this.registry.get(id);
    if (!base) return { ok: false, code: 'unknown', message: 'Extension inconnue : ' + id };
    const state = this.ensureGuildState(scope);
    const effective = this.effectiveEntry(id, scope);
    if (effective?.installed) {
      return { ok: false, code: state.trialUsed[id] ? 'already_tried' : 'already_installed', message: state.trialUsed[id] ? 'Essai déjà utilisé pour cette extension sur ce serveur.' : base.name + ' est déjà installée.' };
    }
    if (base.status === 'coming_soon' || base.status === 'invalid' || !base.hasRealHandler) {
      return { ok: false, code: base.status === 'invalid' ? 'invalid' : 'unavailable', message: 'Extension indisponible pour un essai.' };
    }
    if (state.trialUsed[id]) return { ok: false, code: 'already_tried', message: 'Un seul essai est autorisé par extension et par serveur.' };
    const decision = this.canInstall(plan, id, scope);
    if (!decision.allowed) {
      if (decision.code === 'quota') return { ok: false, code: 'quota', message: 'Quota d’extensions gratuit atteint : passe en Premium pour essayer davantage d’extensions.' };
      if (decision.code === 'already_installed') return { ok: false, code: 'already_installed', message: base.name + ' est déjà installée.' };
      return { ok: false, ...(decision.code ? { code: decision.code } : {}), message: 'Essai refusé pour cette extension.' };
    }
    const startedAt = this.now();
    const expiresAt = startedAt + EXTENSION_TRIAL_MS;
    state.installed[id] = true;
    state.enabled[id] = true;
    state.authorized[id] = true;
    state.trialUsed[id] = true;
    state.trialStartedAt[id] = startedAt;
    state.trialExpiresAt[id] = expiresAt;
    this.guard.enable(this.guardKey(id, scope));
    this.enqueuePersist(scope, id);
    const refreshed = this.snapshot(scope).find((item) => item.id === id);
    this.logger?.warn('Essai d’extension démarré', { extension: id, guildId: scope.guildId, expiresAt: new Date(expiresAt).toISOString() });
    return { ok: true, message: base.name + ' : essai de ' + EXTENSION_TRIAL_DAYS + ' jours démarré.', expiresAt: new Date(expiresAt).toISOString(), ...(refreshed ? { entry: refreshed } : {}) };
  }

  trialInfo(id: string, scope?: ExtensionScope): { used: boolean; active: boolean; expiresAt: string | null } {
    const key = scope ? this.scopeKey(scope) : undefined;
    const state = key ? this.guildStates.get(key) : undefined;
    const expires = state?.trialExpiresAt[id];
    const active = Boolean(state?.installed[id] && typeof expires === 'number' && expires > this.now() && this.effectiveEntry(id, scope)?.installed);
    return { used: Boolean(state?.trialUsed[id]), active, expiresAt: typeof expires === 'number' ? new Date(expires).toISOString() : null };
  }

  isAuthorized(id: string, scope?: ExtensionScope): boolean {
    const entry = this.registry.get(id);
    if (!entry) return false;
    if (entry.status === 'installed_default') return true;
    if (!scope) return Boolean(this.effectiveEntry(id, scope)?.installed);
    const state = this.guildStates.get(this.scopeKey(scope));
    return Boolean(state && state.authorized[id] === true && state.installed[id] === true);
  }

  /** Déclare une extension manifeste/catalogue au manager, sans l’autoriser ni l’exécuter. */
  declare(plan: string | null | undefined, id: string, scope?: ExtensionScope): { ok: boolean; code?: string; message: string; entry?: ExtensionRuntimeEntry } {
    const base = this.registry.get(id);
    if (!base) return { ok: false, code: 'unknown', message: 'Extension inconnue : ' + id };
    if (!scope) return { ok: false, code: 'scope_required', message: 'Déclaration indisponible hors serveur.' };
    if (base.status === 'invalid') return { ok: false, code: 'invalid', message: 'Extension invalide : manifeste en erreur.' };
    if (base.status === 'coming_soon' || !base.hasRealHandler) return { ok: false, code: 'unavailable', message: 'Extension indisponible : aucun handler réel.' };
    if (this.effectiveEntry(id, scope)?.installed) return { ok: false, code: 'already_installed', message: base.name + ' est déjà installée.' };
    const decision = this.canInstall(plan, id, scope);
    if (!decision.allowed) return { ok: false, ...(decision.code ? { code: decision.code } : {}), message: decision.code === 'quota' ? 'Quota d’extensions gratuit atteint : passe en Premium.' : decision.reason ?? 'Déclaration refusée.' };
    const state = this.ensureGuildState(scope);
    state.declared[id] = true;
    state.authorized[id] = false;
    state.installed[id] = false;
    this.logger?.warn('Extension déclarée', { extension: id, guildId: scope.guildId });
    const refreshed = this.snapshot(scope).find((item) => item.id === id);
    return { ok: true, message: base.name + ' déclarée : en attente d’autorisation manager.', ...(refreshed ? { entry: refreshed } : {}) };
  }

  /** Autorise une extension déclarée (ou disponible) puis l’active réellement pour ce serveur. */
  authorize(plan: string | null | undefined, id: string, scope?: ExtensionScope): { ok: boolean; code?: string; message: string; entry?: ExtensionRuntimeEntry } {
    const base = this.registry.get(id);
    if (!base) return { ok: false, code: 'unknown', message: 'Extension inconnue : ' + id };
    if (!scope) return { ok: false, code: 'scope_required', message: 'Autorisation indisponible hors serveur.' };
    if (base.status === 'invalid') return { ok: false, code: 'invalid', message: 'Extension invalide : manifeste en erreur.' };
    if (base.status === 'coming_soon' || !base.hasRealHandler) return { ok: false, code: 'unavailable', message: 'Extension indisponible : aucun handler réel.' };
    const state = this.ensureGuildState(scope);
    if (!state.declared[id] && !this.effectiveEntry(id, scope)?.installed) {
      return { ok: false, code: 'not_declared', message: base.name + ' doit d’abord être déclarée.' };
    }
    if (state.installed[id] !== true) {
      const decision = this.canInstall(plan, id, scope);
      if (!decision.allowed) return { ok: false, ...(decision.code ? { code: decision.code } : {}), message: decision.code === 'quota' ? 'Quota d’extensions gratuit atteint : passe en Premium.' : decision.reason ?? 'Autorisation refusée.' };
    }
    state.installed[id] = true;
    state.authorized[id] = true;
    state.declared[id] = true;
    state.enabled[id] = true;
    state.trialExpiresAt[id] = null;
    this.guard.enable(this.guardKey(id, scope));
    this.enqueuePersist(scope, id);
    this.logger?.warn('Extension autorisée', { extension: id, guildId: scope.guildId });
    const refreshed = this.snapshot(scope).find((item) => item.id === id);
    return { ok: true, message: base.name + ' autorisée et activée.', ...(refreshed ? { entry: refreshed } : {}) };
  }

  uninstall(id: string, scope?: ExtensionScope): { ok: boolean; message: string } {
    const entry = this.registry.get(id);
    if (!entry) return { ok: false, message: 'Extension inconnue : ' + id };
    if (scope) {
      const state = this.guildStates.get(this.scopeKey(scope));
      if (entry.status !== 'available' || !state || state.installed[id] !== true) {
        return { ok: false, message: 'Extension non désinstallable ou introuvable.' };
      }
      state.installed[id] = false;
      state.authorized[id] = false;
      state.declared[id] = false;
      state.enabled[id] = false;
      this.guard.disable(this.guardKey(id, scope), 'extension retirée depuis le panneau manager');
      this.enqueuePersist(scope, id);
      return { ok: true, message: entry.name + ' désinstallée.' };
    }
    const uninstall = this.registry.uninstall;
    if (!uninstall || !uninstall.call(this.registry, id)) {
      return { ok: false, message: 'Extension non désinstallable ou introuvable.' };
    }
    return { ok: true, message: entry.name + ' désinstallée.' };
  }

  setEnabled(id: string, enabled: boolean, scope?: ExtensionScope): { ok: boolean; message: string; entry?: ExtensionRuntimeEntry } {
    const entry = this.effectiveEntry(id, scope);
    if (!entry) return { ok: false, message: 'Extension inconnue : ' + id };
    if (entry.status === 'invalid') return { ok: false, message: 'Extension invalide : ' + (entry.error || 'manifeste en erreur') };
    if (scope && entry.status !== 'installed_default') {
      const state = this.guildStates.get(this.scopeKey(scope));
      if (state?.declared[id] && state.authorized[id] !== true) return { ok: false, code: 'not_authorized', message: entry.name + ' doit d’abord être autorisée par le manager.' } as { ok: boolean; message: string; entry?: ExtensionRuntimeEntry };
    }
    if (entry.status === 'coming_soon' || !entry.installed || !entry.hasRealHandler) {
      return { ok: false, message: 'Bientôt disponible : cette extension n’est pas installable tant qu’elle n’a pas de handler réel.' };
    }
    if (scope && entry.status !== 'installed_default') {
      const state = this.guildStates.get(this.scopeKey(scope));
      if (state && state.authorized[id] !== true) return { ok: false, code: 'not_authorized', message: entry.name + ' doit d’abord être autorisée par le manager.' } as { ok: boolean; message: string; entry?: ExtensionRuntimeEntry };
    }
    const gkey = this.guardKey(id, scope);
    if (enabled) this.guard.enable(gkey);
    else this.guard.disable(gkey, 'désactivée depuis le panneau manager');
    if (scope) {
      this.ensureGuildState(scope).enabled[id] = enabled;
      this.enqueuePersist(scope, id);
    }
    const health = this.health(id, scope);
    const refreshed = this.snapshot(scope).find((item) => item.id === id);
    this.logger?.warn(enabled ? 'Extension activée' : 'Extension désactivée', { extension: id, ...(scope ? { guildId: scope.guildId } : {}), health: health.status });
    return { ok: true, message: entry.name + (enabled ? ' activée.' : ' désactivée.'), ...(refreshed ? { entry: refreshed } : {}) };
  }

  isolate(id: string, reason: string = 'isolement manuel', scope?: ExtensionScope): { ok: boolean; message: string } {
    const entry = this.effectiveEntry(id, scope);
    if (!entry || !entry.installed) return { ok: false, message: 'Extension installée introuvable.' };
    this.guard.disable(this.guardKey(id, scope), reason);
    if (scope) {
      this.ensureGuildState(scope).enabled[id] = false;
      this.enqueuePersist(scope, id);
    }
    this.logger?.warn('Extension isolée', { extension: id, ...(scope ? { guildId: scope.guildId } : {}), reason: maskProviderSecrets(reason) });
    return { ok: true, message: entry.name + ' isolée sans interrompre le bot.' };
  }

  registerProvider(id: string, handler: ExtensionProviderHandler): void {
    this.providers.set(id, handler);
  }

  hasProvider(id: string): boolean {
    return this.providers.has(id);
  }

  /** Exécute le handler réel d’une extension interne via timeout + disjoncteur + masquage. */
  async runExtension<T = unknown>(id: string, input: string, scope?: ExtensionScope): Promise<ExtensionProviderResult<T>> {
    const startedAt = Date.now();
    const entry = this.effectiveEntry(id, scope);
    if (!entry || !entry.installed || !entry.hasRealHandler || entry.status === 'invalid') {
      return { ok: false, status: 'disabled', error: 'Extension indisponible.', durationMs: Date.now() - startedAt };
    }
    const current = this.health(id, scope);
    if (current.status === 'disabled') return { ok: false, status: 'disabled', error: 'Extension désactivée.', durationMs: Date.now() - startedAt };
    if (current.isolated) return { ok: false, status: 'circuit_open', error: 'Extension momentanément isolée après une erreur.', durationMs: Date.now() - startedAt };
    const handler = this.providers.get(id);
    if (!handler) return { ok: false, status: 'provider_error', error: 'Aucun handler réel enregistré pour cette extension.', durationMs: Date.now() - startedAt };
    const result = await this.guard.invoke<T>(this.guardKey(id, scope), async () => (await handler(input)) as T);
    if (!result.ok) {
      this.logger?.warn('Erreur d’extension isolée', { extension: id, ...(scope ? { guildId: scope.guildId } : {}), status: result.status, error: result.error });
    }
    return result;
  }

  async runCommand<T>(commandName: string, task: () => T | Promise<T>, scope?: ExtensionScope): Promise<ExtensionProviderResult<T>> {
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
    const entry = this.effectiveEntry(owner, scope);
    if (!entry || !entry.installed || !entry.hasRealHandler || entry.status === 'invalid') {
      return { ok: false, status: 'disabled', error: 'Extension indisponible.', durationMs: Date.now() - startedAt };
    }
    const current = this.health(owner, scope);
    if (current.status === 'disabled') return { ok: false, status: 'disabled', error: 'Extension désactivée.', durationMs: Date.now() - startedAt };
    if (current.isolated) return { ok: false, status: 'circuit_open', error: 'Extension momentanément isolée après une erreur.', durationMs: Date.now() - startedAt };
    const result = await this.guard.invoke(this.guardKey(owner, scope), task);
    if (!result.ok) {
      this.logger?.warn('Erreur d’extension isolée', { extension: owner, command: commandName, ...(scope ? { guildId: scope.guildId } : {}), status: result.status, error: result.error });
    }
    return result;
  }

  helpItems(scope?: ExtensionScope): ExtensionHelpItem[] {
    return this.snapshot(scope).map((entry) => ({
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

export function createExtensionRuntime(loaded?: ExtensionLoadResult, logger?: { warn: (msg: string, meta?: unknown) => void }, stateStore?: ExtensionStateStore, now?: () => number): ExtensionRuntime {
  return new ExtensionRuntime({ registry: new ExtensionRegistry(loaded), ...(logger ? { logger } : {}), ...(stateStore ? { stateStore } : {}), ...(now ? { now } : {}) });
}

export function describeExtensionStatus(entry: Pick<ExtensionRegistryEntry, 'status' | 'free' | 'quotaExempt'>): string {
  if (entry.status === 'installed_default') return entry.free ? (entry.quotaExempt ? 'Gratuite · hors quota Free' : 'Gratuite') : 'Installée par défaut';
  return extensionStatusLabel(entry.status);
}

export type { ExtensionProviderStatus };
