/**
 * Pont opt-in n0mit SchoolBot (V2-116).
 *
 * Connecteur desactive par defaut : il ne s'active que si `SCHOOLBOT_BRIDGE_ENABLED`
 * vaut `true`/`1` ET si `SCHOOLBOT_BRIDGE_HMAC_SECRET` fait au moins 32 caracteres.
 *
 * Regles de securite tenues par ce module :
 * - authentification HMAC-SHA256 sur (methode, chemin, timestamp, nonce, sha256(corps)) ;
 * - fenetre temporelle bornee et detection de rejeu par nonce ;
 * - aucun secret, mot de passe, code d'envoi ou jeton n'est stocke, renvoye ou journalise ;
 * - les etats d'instance et syntheses d'incidents sont bornes et masques avant usage ;
 * - apercu Components V2 avec repli embed classique.
 */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { redactSecrets } from '@nomite/core';
import { appEmoji } from './app-emoji-views';
import { buildComponentsV2TextPayload } from './components-v2-compat';

/** Version du protocole du pont, publiee dans les reponses de statut. */
export const SCHOOLBOT_BRIDGE_VERSION = '1';
/** Prefixe des routes du connecteur. */
export const SCHOOLBOT_BRIDGE_PREFIX = '/api/schoolbot/v1';
/** Taille maximale acceptee pour un corps de requete. */
export const SCHOOLBOT_BRIDGE_MAX_BODY_BYTES = 32 * 1024;
/** Fenetre temporelle par defaut toleree autour de l'horodatage signe. */
export const SCHOOLBOT_BRIDGE_TIMESTAMP_SKEW_MS = 5 * 60_000;
/** Duree de conservation d'un nonce pour la detection de rejeu. */
export const SCHOOLBOT_BRIDGE_NONCE_TTL_MS = 10 * 60_000;
/** Longueur minimale du secret HMAC partage. */
export const SCHOOLBOT_BRIDGE_SECRET_MIN_LENGTH = 32;
/** Longueur maximale d'un texte V2 produit par ce module. */
export const SCHOOLBOT_BRIDGE_MAX_TEXT_LENGTH = 3800;

/** Variables d'environnement du pont, toutes optionnelles. */
export const SCHOOLBOT_BRIDGE_ENV = {
  enabled: 'SCHOOLBOT_BRIDGE_ENABLED',
  secret: 'SCHOOLBOT_BRIDGE_HMAC_SECRET',
  skewSeconds: 'SCHOOLBOT_BRIDGE_MAX_SKEW_SECONDS',
} as const;

/** En-tetes signes. */
export const SCHOOLBOT_BRIDGE_HEADERS = {
  timestamp: 'x-schoolbot-timestamp',
  nonce: 'x-schoolbot-nonce',
  signature: 'x-schoolbot-signature',
  instance: 'x-schoolbot-instance',
} as const;

export type SchoolbotHeaderValue = string | string[] | undefined;
export type SchoolbotEnvLike = Record<string, string | undefined>;

export interface SchoolbotBridgeConfig {
  /** Opt-in explicite present. */
  readonly enabled: boolean;
  /** Secret HMAC present et assez long. */
  readonly configured: boolean;
  /** Connecteur reellement actif (opt-in + secret). */
  readonly active: boolean;
  readonly secretLength: number;
  readonly timestampSkewMs: number;
  readonly reason: 'actif' | 'opt-in absent' | 'secret absent' | 'secret trop court';
}

function envValue(env: SchoolbotEnvLike, key: string): string {
  return String(env[key] ?? '').trim();
}

function skewFromEnv(env: SchoolbotEnvLike): number {
  const raw = Number(envValue(env, SCHOOLBOT_BRIDGE_ENV.skewSeconds));
  if (!Number.isFinite(raw) || raw <= 0) return SCHOOLBOT_BRIDGE_TIMESTAMP_SKEW_MS;
  return Math.min(15 * 60_000, Math.max(30_000, Math.trunc(raw) * 1000));
}

/** Lecture pure de la configuration : aucun secret n'est expose. */
export function schoolbotBridgeConfig(env: SchoolbotEnvLike = process.env as SchoolbotEnvLike): SchoolbotBridgeConfig {
  const flag = envValue(env, SCHOOLBOT_BRIDGE_ENV.enabled).toLowerCase();
  const enabled = flag === 'true' || flag === '1';
  const secretLength = envValue(env, SCHOOLBOT_BRIDGE_ENV.secret).length;
  const configured = secretLength >= SCHOOLBOT_BRIDGE_SECRET_MIN_LENGTH;
  const active = enabled && configured;
  const reason: SchoolbotBridgeConfig['reason'] = !enabled
    ? 'opt-in absent'
    : secretLength === 0
      ? 'secret absent'
      : !configured
        ? 'secret trop court'
        : 'actif';
  return { enabled, configured, active, secretLength, timestampSkewMs: skewFromEnv(env), reason };
}

export function hashSchoolbotBody(raw: string | Buffer): string {
  return createHash('sha256').update(raw).digest('hex');
}

/** Chaine canonique signee par le client : methode, chemin, horodatage, nonce, empreinte du corps. */
export function canonicalSchoolbotSignature(input: { method: string; path: string; timestamp: string; nonce: string; body: string | Buffer }): string {
  return input.method.toUpperCase() + '\n' + input.path + '\n' + input.timestamp + '\n' + input.nonce + '\n' + hashSchoolbotBody(input.body);
}

export function signSchoolbotRequest(input: { method: string; path: string; timestamp: string; nonce: string; body: string | Buffer; secret: string }): string {
  return createHmac('sha256', input.secret).update(canonicalSchoolbotSignature(input)).digest('hex');
}

function sameSchoolbotSecret(a: string, b: string): boolean {
  return timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());
}

function headerValue(headers: Record<string, SchoolbotHeaderValue>, name: string): string {
  const value = headers[name] ?? headers[name.toLowerCase()];
  return typeof value === 'string' ? value.trim() : '';
}

export type SchoolbotAuthReason = 'disabled' | 'timestamp' | 'nonce' | 'signature' | 'replay';

export type SchoolbotAuthResult =
  | { ok: true }
  | { ok: false; status: number; error: string; reason: SchoolbotAuthReason };

/** Authentification HMAC + fenetre temporelle + anti-rejeu, sans jamais journaliser de secret. */
export class SchoolbotBridgeGuard {
  private readonly config: SchoolbotBridgeConfig;
  private readonly secret: string;
  private readonly now: () => number;
  private readonly maxNonces: number;
  private readonly nonces = new Map<string, number>();

  constructor(options: { env?: SchoolbotEnvLike; now?: () => number; maxNonces?: number } = {}) {
    const env = options.env ?? (process.env as SchoolbotEnvLike);
    this.config = schoolbotBridgeConfig(env);
    this.secret = envValue(env, SCHOOLBOT_BRIDGE_ENV.secret);
    this.now = options.now ?? (() => Date.now());
    this.maxNonces = options.maxNonces ?? 2000;
  }

  get active(): boolean {
    return this.config.active;
  }

  get timestampSkewMs(): number {
    return this.config.timestampSkewMs;
  }

  /** Statut publiable : aucun secret, aucun fragment de secret. */
  status(): Record<string, unknown> {
    return {
      protocol: SCHOOLBOT_BRIDGE_VERSION,
      enabled: this.config.enabled,
      configured: this.config.configured,
      active: this.config.active,
      reason: this.config.reason,
      secretLength: this.config.secretLength,
      timestampSkewMs: this.config.timestampSkewMs,
      activeNonces: this.nonces.size,
    };
  }

  private prune(now: number): void {
    for (const [nonce, expiresAt] of this.nonces) if (expiresAt <= now) this.nonces.delete(nonce);
  }

  authenticate(input: { headers: Record<string, SchoolbotHeaderValue>; method: string; path: string; rawBody: string | Buffer }): SchoolbotAuthResult {
    if (!this.config.active) return { ok: false, status: 503, error: 'connecteur SchoolBot inactif', reason: 'disabled' };
    const now = this.now();
    const timestampRaw = headerValue(input.headers, SCHOOLBOT_BRIDGE_HEADERS.timestamp);
    if (!/^\d{10,13}$/.test(timestampRaw)) return { ok: false, status: 401, error: 'horodatage SchoolBot invalide', reason: 'timestamp' };
    const timestampMs = timestampRaw.length === 10 ? Number(timestampRaw) * 1000 : Number(timestampRaw);
    if (!Number.isFinite(timestampMs) || Math.abs(now - timestampMs) > this.config.timestampSkewMs) {
      return { ok: false, status: 401, error: 'horodatage SchoolBot expire', reason: 'timestamp' };
    }
    const nonce = headerValue(input.headers, SCHOOLBOT_BRIDGE_HEADERS.nonce);
    if (!/^[A-Za-z0-9_-]{16,96}$/.test(nonce)) return { ok: false, status: 401, error: 'nonce SchoolBot invalide', reason: 'nonce' };
    const signature = headerValue(input.headers, SCHOOLBOT_BRIDGE_HEADERS.signature).toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(signature)) return { ok: false, status: 401, error: 'signature SchoolBot invalide', reason: 'signature' };
    const expected = signSchoolbotRequest({
      method: input.method,
      path: input.path,
      timestamp: timestampRaw,
      nonce,
      body: input.rawBody,
      secret: this.secret,
    });
    if (!sameSchoolbotSecret(signature, expected)) return { ok: false, status: 401, error: 'signature SchoolBot invalide', reason: 'signature' };
    this.prune(now);
    if (this.nonces.has(nonce)) return { ok: false, status: 409, error: 'rejeu detecte : nonce deja utilise', reason: 'replay' };
    while (this.nonces.size >= this.maxNonces) {
      const oldest = this.nonces.keys().next().value;
      if (oldest === undefined) break;
      this.nonces.delete(oldest);
    }
    this.nonces.set(nonce, now + SCHOOLBOT_BRIDGE_NONCE_TTL_MS);
    return { ok: true };
  }
}

/** Champs interdits : jamais stockes, jamais retransmis. */
const FORBIDDEN_FIELD = /(pass(word|wd|phrase)?|pwd|send[_-]?codes?|otp|totp|2fa|token|secret|hmac|api[_-]?key|authorization|bearer|cookie|credential|session|licen[cs]e|private[_-]?key|salt)/i;

/** Liste des chemins de champs sensibles presents (noms uniquement, jamais de valeur). */
export function schoolbotForbiddenFields(value: unknown, limit = 20): string[] {
  const found: string[] = [];
  const walk = (node: unknown, prefix: string, depth: number): void => {
    if (found.length >= limit || depth > 4 || !node || typeof node !== 'object') return;
    for (const [key, child] of Object.entries(node as Record<string, unknown>)) {
      const path = prefix ? prefix + '.' + key : key;
      if (FORBIDDEN_FIELD.test(key)) {
        found.push(path);
        continue;
      }
      walk(child, path, depth + 1);
    }
  };
  walk(value, '', 0);
  return found;
}

/** Masque un identifiant en conservant les 4 derniers caracteres ; les mentions Discord restent intactes. */
export function maskSchoolbotIdentifier(value: unknown): string {
  const raw = typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim();
  if (!raw) return 'inconnu';
  if (/^<[#@!&]?\d+>$/.test(raw)) return raw;
  if (/^\d{4,}$/.test(raw)) return '…' + raw.slice(-4);
  if (raw.length <= 4) return '…' + raw;
  return raw.slice(0, 2) + '…' + raw.slice(-2);
}

/** Masque un texte libre : mentions conservees, jetons et licences masques, marqueurs internes retires. */
export function maskSchoolbotText(value: unknown, maxLength = 200): string {
  const raw = typeof value === 'string' ? value : value == null ? '' : String(value);
  if (!raw) return '';
  const mentions: string[] = [];
  const placeheld = raw.replace(/<[#@!&]?\d+>/g, (match) => {
    mentions.push(match);
    return '\u0000M' + String(mentions.length - 1) + '\u0000';
  });
  let text = redactSecrets(placeheld);
  text = text.replace(
    /((?:mot\s*de\s*passe|mot-de-passe|password|passwd|mdp|secret|token|jeton|cl[ée]|code|otp|hmac|api[_-]?key)\s*[:=]\s*)(?:"[^"]*"|'[^']*'|\S+)/gi,
    '$1••••',
  );
  text = text.replace(/NT-[0-9A-F]{4}(?:-[0-9A-F]{4}){3}/gi, 'NT-••••-••••-••••-••••');
  text = text.replace(/\b[A-Za-z0-9_-]{32,}\b/g, '••••');
  text = text.replace(/\bV2-\d+\b/gi, '');
  text = text.replace(/\u0000M(\d+)\u0000/g, (_match, index: string) => mentions[Number(index)] ?? '');
  text = text.replace(/\s+/g, ' ').trim();
  return text.length > maxLength ? text.slice(0, Math.max(1, maxLength - 1)) + '…' : text;
}

function clampCount(value: unknown): number {
  const raw = Number(value);
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  return Math.min(1_000_000, Math.trunc(raw));
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export interface SchoolbotStatusSnapshot {
  instance: string;
  version: string;
  uptimeSec: number;
  guilds: number;
  members: number;
  modules: { active: number; total: number };
  checks: { ok: number; warn: number; error: number };
  lastError: string | null;
  reportedAt: string | null;
}

export interface SchoolbotSanitizedStatus {
  snapshot: SchoolbotStatusSnapshot;
  droppedFields: string[];
}

/** Etat d'instance borne et masque : les champs sensibles sont retires avant tout usage. */
export function sanitizeSchoolbotStatus(input: unknown): SchoolbotSanitizedStatus {
  const droppedFields = schoolbotForbiddenFields(input);
  const source = record(input);
  const modulesSource = record(source.modules ?? source.moduleCounts);
  const checksSource = record(source.checks ?? source.health);
  const lastError = maskSchoolbotText(source.lastError ?? source.error, 200);
  const updatedAt = typeof source.reportedAt === 'string' ? Date.parse(source.reportedAt) : Number.NaN;
  const snapshot: SchoolbotStatusSnapshot = {
    instance: maskSchoolbotIdentifier(source.instanceId ?? source.instance ?? source.guildId),
    version: maskSchoolbotText(source.version, 40) || 'inconnue',
    uptimeSec: clampCount(source.uptimeSec),
    guilds: clampCount(source.guilds ?? source.guildCount),
    members: clampCount(source.members ?? source.memberCount),
    modules: { active: clampCount(modulesSource.active), total: clampCount(modulesSource.total) },
    checks: { ok: clampCount(checksSource.ok), warn: clampCount(checksSource.warn), error: clampCount(checksSource.error) },
    lastError: lastError || null,
    reportedAt: Number.isFinite(updatedAt) ? new Date(updatedAt).toISOString() : null,
  };
  return { snapshot, droppedFields };
}

export type SchoolbotSeverity = 'info' | 'avertissement' | 'critique';
const SEVERITY_ORDER: Record<SchoolbotSeverity, number> = { info: 0, avertissement: 1, critique: 2 };

export interface SchoolbotIncident {
  id: string;
  severity: SchoolbotSeverity;
  title: string;
  detail: string;
  at: string | null;
}

function normalizeSeverity(value: unknown): SchoolbotSeverity {
  const raw = maskSchoolbotText(value, 40).toLowerCase();
  if (!raw) return 'info';
  if (/(critique|critical|fatal|panne|outage|error|erreur|down)/.test(raw)) return 'critique';
  if (/(avert|warn|degrad|slow|lent|partial)/.test(raw)) return 'avertissement';
  return 'info';
}

/** Normalise une liste d'incidents : bornes, masquage, severites traduites. */
export function normalizeSchoolbotIncidents(input: unknown, limit = 10): SchoolbotIncident[] {
  const container = record(input);
  const list = Array.isArray(input) ? input : Array.isArray(container.incidents) ? container.incidents : [];
  return list.slice(0, Math.max(1, Math.min(20, limit))).map((raw, index) => {
    const item = record(raw);
    const at = typeof item.at === 'string' ? Date.parse(item.at) : Number.NaN;
    return {
      id: maskSchoolbotIdentifier(item.id ?? 'I' + String(index + 1)),
      severity: normalizeSeverity(item.severity ?? item.level),
      title: maskSchoolbotText(item.title ?? item.label ?? item.name, 120) || 'Incident sans titre',
      detail: maskSchoolbotText(item.detail ?? item.message ?? item.description, 240),
      at: Number.isFinite(at) ? new Date(at).toISOString() : null,
    };
  });
}

export interface SchoolbotStaffReview {
  count: number;
  highestSeverity: SchoolbotSeverity;
  instance: string;
  lines: string[];
  createdAt: string;
}

/** Synthese destinee a la revue staff : masquee, bornee, sans aucun secret. */
export function buildSchoolbotStaffReview(input: unknown, options: { instanceId?: unknown; now?: () => number; limit?: number } = {}): SchoolbotStaffReview {
  const incidents = normalizeSchoolbotIncidents(input, options.limit ?? 10);
  const highest = incidents.reduce<SchoolbotSeverity>((acc, incident) => (SEVERITY_ORDER[incident.severity] > SEVERITY_ORDER[acc] ? incident.severity : acc), 'info');
  const now = (options.now ?? (() => Date.now()))();
  return {
    count: incidents.length,
    highestSeverity: highest,
    instance: maskSchoolbotIdentifier(options.instanceId ?? record(input).instanceId),
    lines: incidents.map((incident) => {
      const head = '[' + incident.severity + '] ' + incident.title;
      const body = incident.detail ? ' — ' + incident.detail : '';
      const when = incident.at ? ' (' + incident.at + ')' : '';
      return maskSchoolbotText(head + body + when, 280);
    }),
    createdAt: new Date(now).toISOString(),
  };
}

function bridgeEmoji(): string {
  for (const key of ['securite', 'logs', 'structure', 'ecole']) {
    try {
      const emoji = appEmoji(key, '');
      if (emoji) return emoji;
    } catch {
      // manifeste d emojis indisponible : on garde le repli texte.
    }
  }
  return '🛰️';
}

export interface SchoolbotPreviewResult {
  mode: 'v2' | 'legacy';
  text: string;
  payload?: unknown;
  embed: { title: string; description: string; fields: Array<{ name: string; value: string; inline?: boolean }>; footer: string };
  truncated: boolean;
}

/** Apercu Components V2 de la synthese, avec repli embed si V2 n'est pas disponible. */
export function buildSchoolbotIncidentPreview(review: SchoolbotStaffReview, options: { v2Available?: boolean; maxLength?: number } = {}): SchoolbotPreviewResult {
  const maxLength = Math.min(SCHOOLBOT_BRIDGE_MAX_TEXT_LENGTH, Math.max(400, options.maxLength ?? SCHOOLBOT_BRIDGE_MAX_TEXT_LENGTH));
  const header = bridgeEmoji() + ' **Pont SchoolBot — synthese d\'incidents**';
  const summary = [
    'Instance : ' + review.instance,
    'Gravite maximale : ' + review.highestSeverity,
    'Incidents recus : ' + String(review.count),
  ];
  const body = review.lines.length ? review.lines.map((line) => '• ' + line) : ['• aucun incident transmis'];
  const footer = 'Synthese preparee pour revue staff, aucun secret transmis.';
  const full = [header, '', ...summary, '', ...body, '', footer].join('\n');
  const truncated = full.length > maxLength;
  const text = truncated ? full.slice(0, maxLength - 1) + '…' : full;
  const embed = {
    title: 'Pont SchoolBot — synthese d\'incidents',
    description: text,
    fields: [
      { name: 'Instance', value: review.instance, inline: true },
      { name: 'Gravite maximale', value: review.highestSeverity, inline: true },
      { name: 'Incidents', value: String(review.count), inline: true },
    ],
    footer,
  };
  if (options.v2Available) return { mode: 'v2', text, payload: buildComponentsV2TextPayload(text), embed, truncated };
  return { mode: 'legacy', text, embed, truncated };
}

export interface SchoolbotHttpRequest {
  method: string;
  path: string;
  headers: Record<string, SchoolbotHeaderValue>;
  ip?: string;
  rawBody: string | Buffer;
}

export interface SchoolbotHttpResponse {
  status: number;
  body: Record<string, unknown>;
  headers?: Record<string, string>;
}

export interface SchoolbotBridgeRuntime {
  status(): Record<string, unknown>;
  handle(request: SchoolbotHttpRequest): Promise<SchoolbotHttpResponse>;
}

export interface SchoolbotBridgeOptions {
  env?: SchoolbotEnvLike;
  now?: () => number;
  v2Available?: boolean;
  onStaffReview?: (review: SchoolbotStaffReview) => void | Promise<void>;
  onStatus?: (snapshot: SchoolbotStatusSnapshot) => void | Promise<void>;
}

function parseJsonBody(raw: string | Buffer): { ok: true; value: Record<string, unknown> } | { ok: false; status: number; error: string } {
  const buffer = typeof raw === 'string' ? Buffer.from(raw, 'utf8') : raw;
  if (!buffer.length) return { ok: false, status: 400, error: 'corps JSON requis' };
  if (buffer.length > SCHOOLBOT_BRIDGE_MAX_BODY_BYTES) return { ok: false, status: 413, error: 'corps de requete trop volumineux' };
  try {
    const parsed = JSON.parse(buffer.toString('utf8')) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ok: false, status: 400, error: 'objet JSON attendu' };
    return { ok: true, value: parsed as Record<string, unknown> };
  } catch {
    return { ok: false, status: 400, error: 'JSON invalide' };
  }
}

/** Traitement des routes du pont : 404 hors prefixe, 503 si opt-in absent, HMAC obligatoire. */
export async function handleSchoolbotRequest(
  request: SchoolbotHttpRequest,
  deps: { guard: SchoolbotBridgeGuard; onStaffReview?: (review: SchoolbotStaffReview) => void | Promise<void>; onStatus?: (snapshot: SchoolbotStatusSnapshot) => void | Promise<void>; v2Available?: boolean; now?: () => number },
): Promise<SchoolbotHttpResponse> {
  const cleanPath = request.path.split('?')[0]!.replace(/\/+$/, '');
  if (!cleanPath.startsWith(SCHOOLBOT_BRIDGE_PREFIX)) return { status: 404, body: { error: 'route SchoolBot inconnue' } };
  const route = cleanPath.slice(SCHOOLBOT_BRIDGE_PREFIX.length) || '/';
  const method = request.method.toUpperCase();
  const auth = deps.guard.authenticate({ headers: request.headers, method, path: cleanPath, rawBody: request.rawBody });
  if (!auth.ok) return { status: auth.status, body: { ok: false, error: auth.error, reason: auth.reason } };

  if (route === '/ping' && method === 'GET') {
    return { status: 200, body: { ok: true, protocol: SCHOOLBOT_BRIDGE_VERSION, status: deps.guard.status() } };
  }

  if (method === 'POST' && (route === '/status' || route === '/instance-status')) {
    const parsed = parseJsonBody(request.rawBody);
    if (!parsed.ok) return { status: parsed.status, body: { ok: false, error: parsed.error } };
    const { snapshot, droppedFields } = sanitizeSchoolbotStatus(parsed.value);
    if (deps.onStatus) await deps.onStatus(snapshot);
    return { status: 200, body: { ok: true, accepted: true, snapshot, droppedFields } };
  }

  if (method === 'POST' && (route === '/incident' || route === '/incidents')) {
    const parsed = parseJsonBody(request.rawBody);
    if (!parsed.ok) return { status: parsed.status, body: { ok: false, error: parsed.error } };
    const review = buildSchoolbotStaffReview(parsed.value, { instanceId: parsed.value.instanceId ?? request.headers[SCHOOLBOT_BRIDGE_HEADERS.instance], now: deps.now });
    const preview = buildSchoolbotIncidentPreview(review, { v2Available: deps.v2Available });
    if (deps.onStaffReview) await deps.onStaffReview(review);
    return {
      status: 200,
      body: {
        ok: true,
        accepted: true,
        review: { count: review.count, highestSeverity: review.highestSeverity, instance: review.instance, lines: review.lines },
        preview: { mode: preview.mode, length: preview.text.length, truncated: preview.truncated },
      },
    };
  }

  return { status: 404, body: { ok: false, error: 'route SchoolBot inconnue' } };
}

/** Fabrique le pont complet utilise par le serveur HTTP. */
export function createSchoolbotBridge(options: SchoolbotBridgeOptions = {}): SchoolbotBridgeRuntime {
  const guard = new SchoolbotBridgeGuard({ env: options.env, now: options.now });
  return {
    status: () => guard.status(),
    handle: (request) => handleSchoolbotRequest(request, {
      guard,
      onStaffReview: options.onStaffReview,
      onStatus: options.onStatus,
      v2Available: options.v2Available,
      now: options.now,
    }),
  };
}
