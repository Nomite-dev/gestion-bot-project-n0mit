import { jsonResponse } from '../../../../lib/http';
import { createManagerAdminStore, authorizeManagerScope, performManagerAdminAction, type ManagerAction, type ManagerAdminStore } from '../../../../lib/manager-admin';
import { readManagerAdminConfig, readManagerClientConfig } from '../../../../lib/env';
import { maskSecrets } from '../../../../lib/dashboard-format';
import { fetchManagerExtensions } from '../../../../lib/manager-extensions-client';

export const dynamic = 'force-dynamic';

const adminConfig = readManagerAdminConfig(process.env);
const store: ManagerAdminStore | null = adminConfig.ok ? createManagerAdminStore({ keys: adminConfig.keys }) : null;

function notConfigured(details: string[]): Response {
  return jsonResponse({ ok: false, error: 'panel_non_configure', details }, 503);
}

function bearer(request: Request): string {
  const header = request.headers.get('authorization') ?? '';
  if (header.toLowerCase().startsWith('bearer ')) return header.slice(7).trim();
  return '';
}

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

function validIds(botId: unknown, guildId: unknown): boolean {
  return typeof botId === 'string' && typeof guildId === 'string' && ID_RE.test(botId) && ID_RE.test(guildId);
}

const ACTION_TO_MANAGER: Record<string, ManagerAction> = {
  enable: 'extension.toggle',
  disable: 'extension.toggle',
  isolate: 'extension.isolate',
  trial: 'extension.trial',
  declare: 'extension.declare',
  validate: 'extension.validate',
  authorize: 'extension.validate',
  install: 'extension.install',
  uninstall: 'extension.uninstall',
  remove: 'extension.uninstall',
};

/** Alias acceptés côté API : une seule sémantique auditée par famille d’action. */
export const MANAGER_EXTENSION_ACTION_ALIASES: Readonly<Record<string, string>> = Object.freeze({
  declare: 'declare', declarer: 'declare',
  validate: 'validate', authorize: 'validate', autoriser: 'validate', valider: 'validate',
  install: 'install', ajouter: 'install',
  enable: 'enable', activer: 'enable', disable: 'disable', desactiver: 'disable',
  isolate: 'isolate', isoler: 'isolate', trial: 'trial', essai: 'trial',
  uninstall: 'uninstall', remove: 'uninstall', retirer: 'uninstall', supprimer: 'uninstall',
});

export async function GET(request: Request): Promise<Response> {
  if (!store) return notConfigured(adminConfig.errors);
  const auth = authorizeManagerScope(store, bearer(request), 'extensions.manage');
  if (!auth.ok) return jsonResponse({ ok: false, error: auth.error, reason: auth.reason, missing: auth.missing }, auth.status);
  const cfg = readManagerClientConfig(process.env);
  if (!cfg.ok || !cfg.config) return notConfigured(cfg.errors);
  const url = new URL(request.url);
  const botId = url.searchParams.get('botId') ?? '';
  const guildId = url.searchParams.get('guildId') ?? '';
  if (!validIds(botId, guildId)) return jsonResponse({ ok: false, error: 'botId et guildId obligatoires' }, 400);
  const result = await fetchManagerExtensions({ baseUrl: cfg.config.baseUrl, apiKey: cfg.config.apiKey, botId, guildId });
  if (!result.ok) return jsonResponse(maskSecrets({ ok: false, error: result.error }) as Record<string, unknown>, 502);
  return jsonResponse(maskSecrets({ ok: true, statusCode: result.statusCode, state: result.data }) as Record<string, unknown>, 200);
}

export async function POST(request: Request): Promise<Response> {
  if (!store) return notConfigured(adminConfig.errors);
  let payload: unknown;
  try { payload = await request.json(); } catch { return jsonResponse({ ok: false, error: 'JSON invalide' }, 400); }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return jsonResponse({ ok: false, error: 'corps JSON invalide' }, 400);
  const body = payload as Record<string, unknown>;
  if (!validIds(body.botId, body.guildId)) return jsonResponse({ ok: false, error: 'botId et guildId obligatoires' }, 400);
  const extensionId = typeof body.extensionId === 'string' ? body.extensionId.trim() : '';
  const rawAction = typeof body.action === 'string' ? body.action.trim().toLowerCase() : '';
  const action = MANAGER_EXTENSION_ACTION_ALIASES[rawAction] ?? rawAction;
  const managerAction = ACTION_TO_MANAGER[action];
  if (!extensionId || !managerAction) return jsonResponse({ ok: false, error: 'extensionId et action valides obligatoires' }, 400);
  const rawKey = bearer(request);
  const auth = authorizeManagerScope(store, rawKey, 'extensions.manage');
  if (!auth.ok) return jsonResponse({ ok: false, error: auth.error, reason: auth.reason, missing: auth.missing }, auth.status);
  const cfg = readManagerClientConfig(process.env);
  if (!cfg.ok || !cfg.config) return notConfigured(cfg.errors);
  const bodyForBot: Record<string, unknown> = { extensionId, action };
  if (typeof body.reason === 'string' && body.reason.trim()) bodyForBot.reason = body.reason.trim().slice(0, 200);
  const result = await fetchManagerExtensions({ baseUrl: cfg.config.baseUrl, apiKey: cfg.config.apiKey, botId: String(body.botId), guildId: String(body.guildId), method: 'POST', body: bodyForBot });
  if (!result.ok) {
    const upstream = result.data && typeof result.data === 'object' && !Array.isArray(result.data) ? result.data as Record<string, unknown> : null;
    const httpStatus = result.statusCode === 400 || result.statusCode === 403 || result.statusCode === 409 ? result.statusCode : 502;
    return jsonResponse(maskSecrets({
      ok: false,
      error: result.error,
      ...(typeof upstream?.code === 'string' ? { code: upstream.code } : {}),
      ...(typeof upstream?.message === 'string' ? { message: upstream.message } : {}),
    }) as Record<string, unknown>, httpStatus);
  }
  const audited = performManagerAdminAction(store, {
    rawKey,
    action: managerAction,
    target: extensionId,
    guildId: String(body.guildId),
    metadata: { botId: String(body.botId), extensionId, webAction: action, ...(typeof body.reason === 'string' ? { reason: body.reason.slice(0, 200) } : {}) },
  });
  if ('entry' in audited) {
    return jsonResponse(maskSecrets({ ok: true, statusCode: result.statusCode, result: result.data, audit: audited.entry }) as Record<string, unknown>, 200);
  }
  return jsonResponse({ ok: false, error: audited.error, reason: audited.reason }, audited.status);
}

