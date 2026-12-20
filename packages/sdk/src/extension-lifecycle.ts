import type { ExtensionContractV2 } from './contracts';
import { validateExtensionManifestStrict } from './permissions';

export type ExtensionLifecycleState = 'installed' | 'active' | 'disabled' | 'failed';

export interface ExtensionLifecycleRecord {
  id: string;
  version: string;
  contract: ExtensionContractV2;
  state: ExtensionLifecycleState;
  installedAt: string;
  updatedAt: string;
  previousVersion?: string;
  reason?: string;
}

export type LifecycleResult<T> = { ok: true; value: T } | { ok: false; errors: string[] };

function parseVersion(v: string): [number, number, number] | null {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function compareVersion(a: string, b: string): number {
  const pa = parseVersion(a) ?? [0, 0, 0];
  const pb = parseVersion(b) ?? [0, 0, 0];
  for (let i = 0; i < 3; i += 1) if (pa[i] !== pb[i]) return (pa[i]! > pb[i]! ? 1 : -1);
  return 0;
}

/**
 * Cycle de vie contrôlé d'une extension : installation validée, mise à jour monotone
 * (pas de rétrogradation ni de saut de version majeure), désactivation douce et réactivation.
 */
export class ExtensionLifecycleManager {
  private readonly records = new Map<string, ExtensionLifecycleRecord>();
  private readonly clock: () => Date;

  constructor(options: { clock?: () => Date } = {}) {
    this.clock = options.clock ?? (() => new Date());
  }

  install(input: unknown): LifecycleResult<ExtensionLifecycleRecord> {
    const checked = validateExtensionManifestStrict(input);
    if (!checked.ok) return { ok: false, errors: checked.errors };
    if (this.records.has(checked.contract.id)) return { ok: false, errors: ['extension déjà installée : ' + checked.contract.id] };
    const now = this.clock().toISOString();
    const record: ExtensionLifecycleRecord = { id: checked.contract.id, version: checked.contract.version, contract: checked.contract, state: 'installed', installedAt: now, updatedAt: now };
    this.records.set(record.id, record);
    return { ok: true, value: { ...record } };
  }

  activate(id: string): LifecycleResult<ExtensionLifecycleRecord> {
    const record = this.records.get(id);
    if (!record) return { ok: false, errors: ['extension inconnue : ' + id] };
    if (record.state === 'failed') return { ok: false, errors: ['extension en échec : réinstallation requise'] };
    record.state = 'active';
    delete record.reason;
    record.updatedAt = this.clock().toISOString();
    return { ok: true, value: { ...record } };
  }

  update(id: string, input: unknown): LifecycleResult<ExtensionLifecycleRecord> {
    const record = this.records.get(id);
    if (!record) return { ok: false, errors: ['extension inconnue : ' + id] };
    const checked = validateExtensionManifestStrict(input);
    if (!checked.ok) return { ok: false, errors: checked.errors };
    if (checked.contract.id !== id) return { ok: false, errors: ['identifiant modifié interdit pendant une mise à jour'] };
    const cmp = compareVersion(checked.contract.version, record.version);
    if (cmp <= 0) return { ok: false, errors: ['mise à jour refusée : version ' + checked.contract.version + ' non supérieure à ' + record.version] };
    const oldMajor = parseVersion(record.version)?.[0];
    const newMajor = parseVersion(checked.contract.version)?.[0];
    if (oldMajor !== newMajor) return { ok: false, errors: ['mise à jour majeure interdite sans réinstallation'] };
    const previousVersion = record.version;
    const updated: ExtensionLifecycleRecord = { ...record, contract: checked.contract, version: checked.contract.version, previousVersion, updatedAt: this.clock().toISOString() };
    this.records.set(id, updated);
    return { ok: true, value: { ...updated } };
  }

  deactivate(id: string, reason: string = 'désactivation demandée'): LifecycleResult<ExtensionLifecycleRecord> {
    const record = this.records.get(id);
    if (!record) return { ok: false, errors: ['extension inconnue : ' + id] };
    record.state = 'disabled';
    record.reason = reason;
    record.updatedAt = this.clock().toISOString();
    return { ok: true, value: { ...record } };
  }

  markFailed(id: string, reason: string): LifecycleResult<ExtensionLifecycleRecord> {
    const record = this.records.get(id);
    if (!record) return { ok: false, errors: ['extension inconnue : ' + id] };
    record.state = 'failed';
    record.reason = reason;
    record.updatedAt = this.clock().toISOString();
    return { ok: true, value: { ...record } };
  }

  status(id: string): ExtensionLifecycleRecord | null {
    const r = this.records.get(id);
    return r ? { ...r } : null;
  }

  list(): ExtensionLifecycleRecord[] {
    return [...this.records.values()].map((r) => ({ ...r }));
  }

  canLoad(id: string): boolean {
    return this.records.get(id)?.state === 'active';
  }
}
