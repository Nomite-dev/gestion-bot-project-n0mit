import { randomUUID } from 'node:crypto';
import { redactSecrets } from './observability';

export type AuditSeverity = 'info' | 'warning' | 'critical';

export interface AdminAuditEntry {
  id: string;
  actorId: string;
  action: string;
  target: string | null;
  guildId: string | null;
  severity: AuditSeverity;
  createdAt: string;
  metadata: Record<string, unknown>;
}

const SENSITIVE_KEY = /(token|secret|password|passwd|pwd|api[-_]?key|authorization|cookie|session|credential|private[-_]?key|encryption[-_]?key|licen[cs]e[-_]?key|partner[-_]?key|access[-_]?key)/i;

function redactAuditValue(value: unknown, depth: number): unknown {
  if (typeof value === 'string') return redactSecrets(value);
  if (Array.isArray(value)) return value.map((item) => redactAuditValue(item, depth));
  if (value !== null && typeof value === 'object') return redactAuditMetadata(value, depth + 1);
  return value;
}

/** Retire toute valeur sensible avant stockage ou affichage dans le journal d’audit. */
export function redactAuditMetadata(input: unknown, depth: number = 0): Record<string, unknown> {
  if (depth > 6 || input === null || typeof input !== 'object' || Array.isArray(input)) return {};
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (SENSITIVE_KEY.test(key)) {
      out[key] = '[masqué]';
      continue;
    }
    out[key] = redactAuditValue(value, depth);
  }
  return out;
}

export class AuditEntryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AuditEntryError';
  }
}

export function createAdminAuditEntry(
  input: {
    actorId: string;
    action: string;
    target?: string | null;
    guildId?: string | null;
    severity?: AuditSeverity;
    metadata?: Record<string, unknown>;
  },
  now: number = Date.now(),
): AdminAuditEntry {
  const actorId = input.actorId.trim();
  const action = input.action.trim();
  if (!actorId) throw new AuditEntryError('actorId obligatoire');
  if (!action) throw new AuditEntryError('action obligatoire');
  const target = input.target?.trim() || null;
  const guildId = input.guildId?.trim() || null;
  return {
    id: randomUUID(),
    actorId: redactSecrets(actorId),
    action: redactSecrets(action),
    target: target ? redactSecrets(target) : null,
    guildId: guildId ? redactSecrets(guildId) : null,
    severity: input.severity ?? 'info',
    createdAt: new Date(now).toISOString(),
    metadata: redactAuditMetadata(input.metadata ?? {}),
  };
}

export function formatAuditLine(entry: AdminAuditEntry): string {
  const parts = [entry.createdAt, '[' + entry.severity + ']', redactSecrets(entry.actorId), redactSecrets(entry.action)];
  if (entry.target) parts.push('cible=' + redactSecrets(entry.target));
  if (entry.guildId) parts.push('serveur=' + redactSecrets(entry.guildId));
  return parts.join(' ');
}

export const DEPLOYMENT_RUNBOOK: readonly string[] = [
  'Vérifier la CI verte : typecheck, Vitest, migrations et démarrage à blanc.',
  'Déployer le commit validé sur Render et suivre le statut du déploiement.',
  'Vérifier /health : ok=true, guilds > 0, modules attendus non coupés.',
  'En cas d’échec, utiliser le plan de rollback vers le dernier déploiement live.',
  'Consigner l’action dans le journal d’audit sans jamais écrire de secret.',
];

export interface RollbackPlan {
  safeToRun: boolean;
  requiresApproval: boolean;
  steps: string[];
  reason: string;
}

export function buildRollbackPlan(input: { serviceId: string; currentDeployId: string; previousDeployId: string; reason: string; requestedBy: string }): RollbackPlan {
  const serviceId = input.serviceId.trim();
  const currentDeployId = input.currentDeployId.trim();
  const previousDeployId = input.previousDeployId.trim();
  const reason = input.reason.trim();
  const requestedBy = input.requestedBy.trim();
  const safeToRun = Boolean(serviceId && currentDeployId && previousDeployId && reason && requestedBy && currentDeployId !== previousDeployId);
  return {
    safeToRun,
    requiresApproval: true,
    reason: safeToRun ? reason : 'plan incomplet ou déploiements identiques',
    steps: safeToRun
      ? [
          'Vérifier dans Render que le service ' + serviceId + ' exécute encore le déploiement ' + currentDeployId + '.',
          'Préparer le retour vers le déploiement live précédent ' + previousDeployId + '.',
          'Déclencher le rollout ou redéployer ce commit sans modifier les variables d’environnement.',
          'Contrôler /health puis consigner la décision et la cause dans le journal d’audit.',
        ]
      : ['Rollback refusé : renseigner service, déploiements, raison et demandeur, avec deux déploiements distincts.'],
  };
}
