/**
 * V2-98 - cycle de vie complet des extensions dans le panneau admin.
 * Additif, sans migration : l'etat "indisponible" vit dans module_settings.
 * Toute action est bornee, auditee et refusee sur les extensions socle.
 */
import { redactSecrets } from '@nomite/core';
import type { ExtensionRuntime, ExtensionRuntimeEntry, ExtensionScope } from './extension-registry';

export const EXTENSION_ADMIN_PATH = '/api/admin/extensions';
export const EXTENSION_UNAVAILABLE_MAX = 128;
export const EXTENSION_ID_RE = /^[a-z0-9][a-z0-9-]{1,63}$/;
export const PROTECTED_EXTENSION_IDS: ReadonlySet<string> = new Set(['partenariats', 'faq-auto', 'blacklist', 'blacklist-n0mit-api']);

export interface ExtensionAdminPrismaLike {
  guildExtensionState?: {
    findMany?(args: unknown): Promise<Array<{ extensionId?: string }>>;
    deleteMany?(args: unknown): Promise<unknown>;
  };
  moduleSettings?: {
    findUnique(args: unknown): Promise<{ settings?: unknown } | null>;
    upsert(args: unknown): Promise<unknown>;
  };
  auditLog?: { create(args: unknown): Promise<unknown> };
}

export interface ExtensionAdminEntry {
  id: string;
  name: string;
  status: string;
  protected: boolean;
  installed: boolean;
  active: boolean;
  unavailable: boolean;
  health: { status: string; label: string };
  commands: string[];
  quotaExempt: boolean;
}

export interface ExtensionAdminResult {
  ok: boolean;
  code?: string;
  message: string;
  entries?: ExtensionAdminEntry[];
}

export interface ExtensionAdminHttpResult {
  status: number;
  body: Record<string, unknown>;
}

export interface ExtensionAdminRouteInput {
  method: string;
  path: string;
  query?: URLSearchParams;
  body?: Record<string, unknown>;
  session: boolean;
  csrf: boolean;
  runtime: ExtensionRuntime;
  prisma: ExtensionAdminPrismaLike;
  plan?: string | null;
}

function clean(value: unknown, max = 120): string {
  return redactSecrets(String(value ?? '').replace(/[\r\n\t]+/g, ' ').trim()).slice(0, max);
}

function asRecord(value: unknown): Record<string, any> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, any>) : {};
}

function moduleId(botId: string): string { return botId + ':ext-lifecycle'; }

function isProtected(runtime: ExtensionRuntime, id: string): boolean {
  return PROTECTED_EXTENSION_IDS.has(id) || runtime.registry.get(id)?.status === 'installed_default';
}

async function loadUnavailable(prisma: ExtensionAdminPrismaLike, botId: string, guildId: string): Promise<Set<string>> {
  try {
    const row = await prisma.moduleSettings?.findUnique({ where: { guildId_moduleId: { guildId, moduleId: moduleId(botId) } } });
    const settings = asRecord(row?.settings);
    const raw = asRecord(settings.unavailable);
    return new Set(Object.keys(raw).filter((key) => raw[key] === true).slice(0, EXTENSION_UNAVAILABLE_MAX));
  } catch { return new Set(); }
}

async function saveUnavailable(prisma: ExtensionAdminPrismaLike, botId: string, guildId: string, unavailable: Set<string>): Promise<void> {
  if (!prisma.moduleSettings?.upsert) throw new Error('storage unavailable');
  const values: Record<string, true> = {};
  for (const id of [...unavailable].slice(0, EXTENSION_UNAVAILABLE_MAX)) values[id] = true;
  await prisma.moduleSettings.upsert({
    where: { guildId_moduleId: { guildId, moduleId: moduleId(botId) } },
    update: { settings: { unavailable: values } },
    create: { guildId, moduleId: moduleId(botId), enabled: true, settings: { unavailable: values } },
  });
}

async function audit(prisma: ExtensionAdminPrismaLike, scope: ExtensionScope, action: string, id: string, ok: boolean): Promise<void> {
  try {
    await prisma.auditLog?.create({ data: { action: 'extension.lifecycle.' + action, botId: scope.botId, guildId: scope.guildId, details: { extensionId: id, ok } } });
  } catch { /* l'audit ne doit jamais casser l'action */ }
}

function mapEntry(entry: ExtensionRuntimeEntry, runtime: ExtensionRuntime, unavailable: Set<string>): ExtensionAdminEntry {
  return {
    id: entry.id,
    name: clean(entry.name),
    status: entry.status,
    protected: isProtected(runtime, entry.id),
    installed: entry.installed === true,
    active: entry.active === true,
    unavailable: unavailable.has(entry.id),
    health: { status: entry.health.status, label: clean(entry.health.label, 80) },
    commands: Array.isArray(entry.commands) ? entry.commands.slice(0, 12).map((c) => clean(c, 40)) : [],
    quotaExempt: entry.quotaExempt === true,
  };
}

export async function listExtensionLifecycle(runtime: ExtensionRuntime, prisma: ExtensionAdminPrismaLike, scope: ExtensionScope): Promise<ExtensionAdminEntry[]> {
  await runtime.loadGuild(scope.botId, scope.guildId, true);
  const unavailable = await loadUnavailable(prisma, scope.botId, scope.guildId);
  return runtime.snapshot(scope).map((entry) => mapEntry(entry, runtime, unavailable)).sort((a, b) => Number(b.protected) - Number(a.protected) || a.name.localeCompare(b.name));
}

export interface ExtensionAdminAction {
  action: 'toggle' | 'install' | 'remove' | 'unavailable';
  id: string;
  enabled?: boolean;
  unavailable?: boolean;
}

export async function applyExtensionAdminAction(
  runtime: ExtensionRuntime,
  prisma: ExtensionAdminPrismaLike,
  scope: ExtensionScope,
  plan: string | null | undefined,
  input: ExtensionAdminAction,
): Promise<ExtensionAdminResult> {
  const id = String(input.id ?? '').trim();
  if (!EXTENSION_ID_RE.test(id)) return { ok: false, code: 'invalid_id', message: 'Identifiant d extension invalide.' };
  const base = runtime.registry.get(id);
  if (!base) return { ok: false, code: 'unknown', message: 'Extension inconnue.' };
  await runtime.loadGuild(scope.botId, scope.guildId, true);
  const protectedExtension = isProtected(runtime, id);

  if (input.action === 'unavailable') {
    if (protectedExtension) return { ok: false, code: 'protected', message: 'Extension socle protegee : statut indisponible refuse.' };
    const unavailable = await loadUnavailable(prisma, scope.botId, scope.guildId);
    if (input.unavailable === true) {
      unavailable.add(id);
      const disabled = runtime.setEnabled(id, false, scope);
      if (!disabled.ok) return { ok: false, code: 'action_refused', message: disabled.message };
    } else unavailable.delete(id);
    try { await saveUnavailable(prisma, scope.botId, scope.guildId, unavailable); }
    catch { return { ok: false, code: 'storage_unavailable', message: 'Etat indisponible non enregistre.' }; }
    await runtime.flush();
    await audit(prisma, scope, input.unavailable === true ? 'unavailable' : 'available', id, true);
    const entries = await listExtensionLifecycle(runtime, prisma, scope);
    return { ok: true, message: input.unavailable === true ? clean(base.name) + ' marquee indisponible.' : clean(base.name) + ' de nouveau disponible.', entries };
  }

  if (input.action === 'toggle') {
    const enabled = input.enabled === true;
    const out = runtime.setEnabled(id, enabled, scope);
    if (!out.ok) {
      await audit(prisma, scope, 'toggle', id, false);
      return { ok: false, code: 'action_refused', message: clean(out.message, 180) };
    }
    await runtime.flush();
    await audit(prisma, scope, enabled ? 'enable' : 'disable', id, true);
    return { ok: true, message: clean(out.message, 180), entries: await listExtensionLifecycle(runtime, prisma, scope) };
  }

  if (input.action === 'install') {
    if (protectedExtension) return { ok: false, code: 'protected', message: 'Extension socle deja installee.' };
    const out = runtime.install(plan ?? 'free', id, scope);
    if (!out.ok) {
      await audit(prisma, scope, 'install', id, false);
      return { ok: false, code: out.code ?? 'install_refused', message: clean(out.message, 180) };
    }
    await runtime.flush();
    await audit(prisma, scope, 'install', id, true);
    return { ok: true, message: clean(out.message, 180), entries: await listExtensionLifecycle(runtime, prisma, scope) };
  }

  if (input.action === 'remove') {
    if (protectedExtension) return { ok: false, code: 'protected', message: 'Extension socle protegee : suppression refusee.' };
    const out = runtime.uninstall(id, scope);
    if (!out.ok) {
      await audit(prisma, scope, 'remove', id, false);
      return { ok: false, code: 'remove_refused', message: clean(out.message, 180) };
    }
    try { await prisma.guildExtensionState?.deleteMany?.({ where: { botId: scope.botId, guildId: scope.guildId, extensionId: id } }); } catch { /* etat deja absent */ }
    await runtime.flush();
    await audit(prisma, scope, 'remove', id, true);
    return { ok: true, message: clean(out.message, 180), entries: await listExtensionLifecycle(runtime, prisma, scope) };
  }

  return { ok: false, code: 'unknown_action', message: 'Action inconnue.' };
}

function readScope(query?: URLSearchParams, body?: Record<string, unknown>): ExtensionScope | null {
  const botId = String(query?.get('botId') ?? body?.botId ?? '').trim();
  const guildId = String(query?.get('guildId') ?? body?.guildId ?? '').trim();
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(botId) || !/^\d{5,32}$/.test(guildId)) return null;
  return { botId, guildId };
}

function statusForCode(code?: string): number {
  if (code === 'protected') return 409;
  if (code === 'unknown' || code === 'unknown_action') return 404;
  if (code === 'storage_unavailable') return 503;
  return 400;
}

export async function handleExtensionAdminRequest(input: ExtensionAdminRouteInput): Promise<ExtensionAdminHttpResult | null> {
  if (!input.path.startsWith(EXTENSION_ADMIN_PATH)) return null;
  if (!input.session) return { status: 403, body: { ok: false, code: 'session_required', error: 'session administrateur requise' } };
  const actionPath = input.path === EXTENSION_ADMIN_PATH + '/action';

  if (!actionPath && input.method === 'GET') {
    const scope = readScope(input.query);
    if (!scope) return { status: 400, body: { ok: false, code: 'invalid_input', error: 'botId ou guildId invalide' } };
    try {
      return { status: 200, body: { ok: true, entries: await listExtensionLifecycle(input.runtime, input.prisma, scope) } };
    } catch { return { status: 503, body: { ok: false, code: 'storage_unavailable', error: 'liste des extensions indisponible' } }; }
  }

  if (actionPath && input.method === 'POST') {
    if (!input.csrf) return { status: 403, body: { ok: false, code: 'csrf_invalid', error: 'jeton CSRF invalide ou absent' } };
    const body = input.body ?? {};
    const scope = readScope(undefined, body);
    if (!scope) return { status: 400, body: { ok: false, code: 'invalid_input', error: 'botId ou guildId invalide' } };
    const action = String(body.action ?? '').trim() as ExtensionAdminAction['action'];
    if (!['toggle', 'install', 'remove', 'unavailable'].includes(action)) return { status: 400, body: { ok: false, code: 'invalid_action', error: 'action invalide' } };
    const plan = typeof body.plan === 'string' ? body.plan.slice(0, 20) : null;
    const out = await applyExtensionAdminAction(input.runtime, input.prisma, scope, plan, {
      action,
      id: String(body.id ?? '').trim(),
      ...(typeof body.enabled === 'boolean' ? { enabled: body.enabled } : {}),
      ...(typeof body.unavailable === 'boolean' ? { unavailable: body.unavailable } : {}),
    });
    return { status: out.ok ? 200 : statusForCode(out.code), body: { ...out } };
  }

  return { status: 404, body: { ok: false, code: 'not_found', error: 'route inconnue' } };
}
