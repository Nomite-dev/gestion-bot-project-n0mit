import type { AccessKeyRecord } from '@nomite/core';

/**
 * Lecture et validation de la configuration du panel web.
 * Aucun message d'erreur ne reprend jamais la valeur d'un secret.
 */

export interface ManagerClientConfig {
  baseUrl: string;
  apiKey: string;
}

export interface ManagerClientConfigResult {
  ok: boolean;
  errors: string[];
  config: ManagerClientConfig | null;
}

function isLocalHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1' || hostname === '[::1]';
}

function stripTrailingSlash(value: string): string {
  return value.replace(/\/+$/, '');
}

/** MANAGER_URL doit être une URL https valide (http accepté seulement vers localhost) et MANAGER_API_KEY non vide. */
export function readManagerClientConfig(env: Record<string, string | undefined> = process.env): ManagerClientConfigResult {
  const errors: string[] = [];
  const rawUrl = env.MANAGER_URL?.trim() ?? '';
  const rawKey = env.MANAGER_API_KEY?.trim() ?? '';
  let baseUrl = '';
  if (!rawUrl) {
    errors.push('MANAGER_URL manquant');
  } else {
    try {
      const url = new URL(rawUrl);
      if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocalHost(url.hostname))) {
        errors.push('MANAGER_URL doit être une URL https (http autorisé uniquement vers localhost)');
      }
      if (url.username || url.password) {
        errors.push('MANAGER_URL ne doit pas contenir d identifiants');
      }
      baseUrl = stripTrailingSlash(rawUrl);
    } catch {
      errors.push('MANAGER_URL invalide');
    }
  }
  if (!rawKey) errors.push('MANAGER_API_KEY manquant');
  if (errors.length) return { ok: false, errors, config: null };
  return { ok: true, errors: [], config: { baseUrl, apiKey: rawKey } };
}

export interface ManagerAdminConfigResult {
  ok: boolean;
  errors: string[];
  keys: AccessKeyRecord[];
}

const FORBIDDEN_SECRET_FIELDS = ['rawKey', 'raw_key', 'apiKey', 'api_key', 'key', 'secret', 'token'] as const;

/** MANAGER_ADMIN_KEYS_JSON doit être un tableau JSON non vide de clés (id, fingerprint, scopes) sans aucun secret en clair. */
export function readManagerAdminConfig(env: Record<string, string | undefined> = process.env): ManagerAdminConfigResult {
  const raw = env.MANAGER_ADMIN_KEYS_JSON;
  if (!raw || !raw.trim()) return { ok: false, errors: ['MANAGER_ADMIN_KEYS_JSON manquant'], keys: [] };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, errors: ['MANAGER_ADMIN_KEYS_JSON : JSON invalide'], keys: [] };
  }
  if (!Array.isArray(parsed)) return { ok: false, errors: ['MANAGER_ADMIN_KEYS_JSON : tableau attendu'], keys: [] };
  if (!parsed.length) return { ok: false, errors: ['MANAGER_ADMIN_KEYS_JSON : aucune clé déclarée'], keys: [] };
  const errors: string[] = [];
  parsed.forEach((item, index) => {
    const label = 'clé #' + (index + 1);
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      errors.push(label + ' : objet attendu');
      return;
    }
    const record = item as Record<string, unknown>;
    if (typeof record.id !== 'string' || !record.id.trim()) errors.push(label + ' : id manquant');
    if (typeof record.fingerprint !== 'string' || !record.fingerprint.trim()) errors.push(label + ' : fingerprint manquant');
    if (!Array.isArray(record.scopes) || !record.scopes.every((scope) => typeof scope === 'string' && scope.trim())) {
      errors.push(label + ' : scopes invalides');
    }
    const leaked = FORBIDDEN_SECRET_FIELDS.filter((field) => field in record);
    if (leaked.length) {
      errors.push(label + ' : secret en clair interdit (' + leaked.join(', ') + '), seules les empreintes sont autorisées');
    }
  });
  if (errors.length) return { ok: false, errors, keys: [] };
  return { ok: true, errors: [], keys: parsed as AccessKeyRecord[] };
}

export interface WebConfigReport {
  ready: boolean;
  errors: string[];
}

/** Rapport de configuration pour /api/health : noms de variables et raisons uniquement, jamais de valeur. */
export function webConfigReport(env: Record<string, string | undefined> = process.env): WebConfigReport {
  const client = readManagerClientConfig(env);
  const admin = readManagerAdminConfig(env);
  const errors = [...client.errors, ...admin.errors];
  return { ready: errors.length === 0, errors };
}
