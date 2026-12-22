'use client';

import { useEffect, useMemo, useState } from 'react';
import { summarizeCommandCatalog, type CommandCatalogEntry, type CommandPermissionLevel, type CommandStatus, type CommandVisibility } from '../../../../packages/core/src/command-catalog';
import { COMMAND_CATALOG_GENERATED_AT, COMMAND_CATALOG_SNAPSHOT } from '../lib/command-catalog-data';
import { checkCounterAlignment, countByVisibility, filterCommands, listCategories, listModules, moduleBreakdown } from '../lib/command-explorer';
import { prettySafe } from '../lib/dashboard-format';
import { normalizeManagerModules, type ModuleHealthView } from '../lib/module-health';
import type { ManagerAction } from '../lib/manager-admin';
import { buildManagerExtensionsView } from '../lib/manager-extensions';
import { describeDeployment, describeHttpError, extractConfigIssues, parseAdminMetadata, parseAuditEntries, parsePlatformEvents } from '../lib/panel-state';
import { buildAutomationPanel, buildPilotageState } from '../lib/pilotage';

const DASHBOARD_VERSION = '1.1.0';
const PAGE_SIZE = 40;

interface FetchState { loading: boolean; data: unknown; error: string | null }
interface ModuleRow extends ModuleHealthView { commands: number; preview: number; planned: number; categories: string[]; source: 'live' | 'referentiel' }

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function textValue(value: unknown, fallback = '—'): string {
  return typeof value === 'string' && value.trim() ? value : fallback;
}

function numberValue(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

async function getJson(url: string): Promise<FetchState> {
  try {
    const response = await fetch(url, { cache: 'no-store' });
    const data: unknown = await response.json().catch(() => null);
    return { loading: false, data, error: response.ok ? null : describeHttpError(response.status, data) };
  } catch (err) {
    return { loading: false, data: null, error: err instanceof Error ? err.message : 'erreur réseau' };
  }
}

function permissionLabel(level: CommandPermissionLevel): string {
  return ({ member: 'Membre', moderator: 'Modérateur', admin: 'Administrateur', owner: 'Propriétaire', custom: 'Personnalisée' } as Record<CommandPermissionLevel, string>)[level];
}

function statusLabel(status: CommandStatus): string {
  return ({ implemented: 'Implémentée', preview: 'Aperçu', planned: 'À venir' } as Record<CommandStatus, string>)[status];
}

export default function HomePage() {
  const [managerHealth, setManagerHealth] = useState<FetchState>({ loading: true, data: null, error: null });
  const [webHealth, setWebHealth] = useState<FetchState>({ loading: true, data: null, error: null });
  const [automations, setAutomations] = useState<FetchState>({ loading: true, data: null, error: null });
  const [managerState, setManagerState] = useState<FetchState>({ loading: true, data: null, error: null });
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [permission, setPermission] = useState<CommandPermissionLevel | ''>('');
  const [moduleId, setModuleId] = useState('');
  const [status, setStatus] = useState<CommandStatus | ''>('');
  const [visibility, setVisibility] = useState<CommandVisibility | 'all'>('primary');
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<CommandCatalogEntry | null>(null);
  const [adminKey, setAdminKey] = useState('');
  const [adminAction, setAdminAction] = useState<ManagerAction>('bot.restart');
  const [adminTarget, setAdminTarget] = useState('');
  const [adminGuild, setAdminGuild] = useState('');
  const [adminMetadata, setAdminMetadata] = useState('{}');
  const [adminResult, setAdminResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [auditEntries, setAuditEntries] = useState<unknown[]>([]);
  const [platformEvents, setPlatformEvents] = useState<Array<Record<string, unknown>>>([]);
  const [adminBusy, setAdminBusy] = useState(false);
  const [extensionBotId, setExtensionBotId] = useState('');
  const [extensionsState, setExtensionsState] = useState<FetchState>({ loading: false, data: null, error: null });
  const [extensionBusy, setExtensionBusy] = useState(false);
  const [extensionNotice, setExtensionNotice] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const [manager, web, automationState, state] = await Promise.all([getJson('/api/manager/health'), getJson('/api/health'), getJson('/api/automations'), getJson('/api/manager/state')]);
      if (!alive) return;
      setManagerHealth(manager);
      setWebHealth(web);
      setAutomations(automationState);
      setManagerState(state);
    };
    void load();
    const timer = setInterval(() => { void load(); }, 30000);
    return () => { alive = false; clearInterval(timer); };
  }, []);

  useEffect(() => { setPage(0); }, [query, category, permission, moduleId, status, visibility]);

  const summary = useMemo(() => summarizeCommandCatalog(COMMAND_CATALOG_SNAPSHOT), []);
  const alignment = useMemo(() => checkCounterAlignment(COMMAND_CATALOG_SNAPSHOT), []);
  const visibilityCounts = useMemo(() => countByVisibility(COMMAND_CATALOG_SNAPSHOT), []);
  const categories = useMemo(() => listCategories(COMMAND_CATALOG_SNAPSHOT), []);
  const modules = useMemo(() => listModules(COMMAND_CATALOG_SNAPSHOT), []);
  const managerView = useMemo(() => normalizeManagerModules(managerHealth.data), [managerHealth.data]);
  const managerBody = asRecord(managerHealth.data);
  const managerOk = managerBody?.ok === true || managerBody?.connected === true;
  const automationPanel = useMemo(() => buildAutomationPanel(automations.data), [automations.data]);
  const pilotage = useMemo(() => buildPilotageState(managerState.data), [managerState.data]);
  const deployment = useMemo(() => describeDeployment(managerHealth.data, webHealth.data), [managerHealth.data, webHealth.data]);
  const extensionView = useMemo(() => buildManagerExtensionsView(extensionsState.data), [extensionsState.data]);

  const moduleRows = useMemo<ModuleRow[]>(() => {
    const breakdown = moduleBreakdown(COMMAND_CATALOG_SNAPSHOT);
    const byId = new Map(breakdown.map((item) => [item.id, item]));
    if (managerView.modules.length) {
      return managerView.modules.map((live) => {
        const item = byId.get(live.id);
        return { ...live, commands: item?.commands ?? 0, preview: item?.preview ?? 0, planned: item?.planned ?? 0, categories: item?.categories ?? [], source: 'live' as const };
      });
    }
    return breakdown.map((item) => ({ id: item.id, cut: false, error: null, version: null, commands: item.commands, preview: item.preview, planned: item.planned, categories: item.categories, source: 'referentiel' as const }));
  }, [managerView]);

  const filtered = useMemo(() => filterCommands(COMMAND_CATALOG_SNAPSHOT, { text: query, category, permission, module: moduleId, status, visibility }), [query, category, permission, moduleId, status, visibility]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const visible = filtered.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);

  const resetFilters = () => { setQuery(''); setCategory(''); setPermission(''); setModuleId(''); setStatus(''); setVisibility('primary'); setPage(0); };

  const runAdminAction = async () => {
    if (!adminKey.trim()) { setAdminResult({ ok: false, text: 'Renseigne la clé admin (elle reste uniquement dans cet onglet).' }); return; }
    const parsedMetadata = parseAdminMetadata(adminMetadata);
    if (!parsedMetadata.ok) {
      setAdminResult({ ok: false, text: parsedMetadata.error });
      return;
    }
    const metadata = parsedMetadata.metadata;
    setAdminBusy(true);
    try {
      const response = await fetch('/api/manager/actions', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + adminKey.trim() },
        body: JSON.stringify({ action: adminAction, target: adminTarget.trim() || null, guildId: adminGuild.trim() || null, metadata }),
      });
      const data: unknown = await response.json().catch(() => null);
      setAdminResult({ ok: response.ok, text: response.ok ? prettySafe(data) : describeHttpError(response.status, data) });
    } catch (err) {
      setAdminResult({ ok: false, text: err instanceof Error ? err.message : 'erreur réseau' });
    } finally { setAdminBusy(false); }
  };

  const extensionQuery = () => ({ botId: extensionBotId.trim(), guildId: adminGuild.trim() });

  const loadExtensions = async (keepNotice = false) => {
    const ids = extensionQuery();
    if (!keepNotice) setExtensionNotice(null);
    if (!adminKey.trim() || !ids.botId || !ids.guildId) {
      setExtensionsState({ loading: false, data: null, error: 'Renseigne la clé admin (scope extensions.manage), le botId et le guildId.' });
      return;
    }
    setExtensionBusy(true);
    setExtensionsState((prev) => ({ ...prev, loading: true, error: null }));
    try {
      const response = await fetch('/api/manager/extensions?botId=' + encodeURIComponent(ids.botId) + '&guildId=' + encodeURIComponent(ids.guildId), {
        headers: { authorization: 'Bearer ' + adminKey.trim() },
        cache: 'no-store',
      });
      const data: unknown = await response.json().catch(() => null);
      setExtensionsState({ loading: false, data: response.ok ? data : null, error: response.ok ? null : describeHttpError(response.status, data) });
    } catch (err) {
      setExtensionsState({ loading: false, data: null, error: err instanceof Error ? err.message : 'erreur réseau' });
    } finally { setExtensionBusy(false); }
  };

  const runExtensionAction = async (extensionId: string, action: 'enable' | 'disable' | 'isolate' | 'trial' | 'declare' | 'validate' | 'install' | 'uninstall') => {
    const ids = extensionQuery();
    if (!adminKey.trim() || !ids.botId || !ids.guildId) {
      setExtensionsState({ loading: false, data: null, error: 'Clé admin, botId et guildId obligatoires.' });
      return;
    }
    setExtensionBusy(true);
    setExtensionNotice(null);
    try {
      const response = await fetch('/api/manager/extensions', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + adminKey.trim() },
        body: JSON.stringify({ ...ids, extensionId, action }),
      });
      const data: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const message = data && typeof data === 'object' && !Array.isArray(data) && typeof (data as Record<string, unknown>).error === 'string'
          ? String((data as Record<string, unknown>).error)
          : '';
        setExtensionsState((prev) => ({ ...prev, error: message ? describeHttpError(response.status, data) + ' — ' + message : describeHttpError(response.status, data) }));
        return;
      }
      const result = data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>).result : null;
      const message = result && typeof result === 'object' && !Array.isArray(result) && typeof (result as Record<string, unknown>).message === 'string'
        ? String((result as Record<string, unknown>).message)
        : 'Action appliquée.';
      await loadExtensions(true);
      setExtensionNotice(message);
    } catch (err) {
      setExtensionsState((prev) => ({ ...prev, error: err instanceof Error ? err.message : 'erreur réseau' }));
    } finally { setExtensionBusy(false); }
  };

  const loadAudit = async () => {
    if (!adminKey.trim()) { setAdminResult({ ok: false, text: 'Renseigne la clé admin pour lire l’audit.' }); return; }
    setAdminBusy(true);
    try {
      const response = await fetch('/api/manager/actions?limit=20', { headers: { authorization: 'Bearer ' + adminKey.trim() }, cache: 'no-store' });
      const data: unknown = await response.json().catch(() => null);
      const entries = parseAuditEntries(data);
      const events = parsePlatformEvents(data);
      setAuditEntries(entries);
      setPlatformEvents(events);
      setAdminResult({ ok: response.ok, text: response.ok ? 'Audit chargé : ' + entries.length + ' entrée(s), ' + events.length + ' événement(s).' : describeHttpError(response.status, data) });
    } catch (err) {
      setAdminResult({ ok: false, text: err instanceof Error ? err.message : 'erreur réseau' });
    } finally { setAdminBusy(false); }
  };

  const css = `
    :root { color-scheme: dark; }
    * { box-sizing: border-box; }
    body { margin: 0; background: #0b1020; color: #e6ecff; font-family: system-ui, -apple-system, Segoe UI, sans-serif; }
    .nm-app { max-width: 1440px; margin: 0 auto; padding: 24px; line-height: 1.45; }
    .nm-header { display: flex; flex-wrap: wrap; gap: 16px; justify-content: space-between; align-items: flex-start; margin-bottom: 22px; }
    .nm-title { margin: 0; font-size: clamp(24px, 4vw, 36px); letter-spacing: -0.02em; }
    .nm-sub { margin: 6px 0 0; color: #9fb0d8; }
    .nm-badges { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; }
    .nm-badge { border: 1px solid #2b3b68; background: #121a35; color: #c8d6ff; border-radius: 999px; padding: 5px 10px; font-size: 12px; white-space: nowrap; }
    .nm-badge.ok { border-color: #1f6b4a; background: #0d2a20; color: #8cf0bd; }
    .nm-badge.warn { border-color: #7a5a12; background: #2a200b; color: #ffd57a; }
    .nm-badge.err { border-color: #7d2835; background: #2b1118; color: #ff9fb0; }
    .nm-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin-bottom: 20px; }
    .nm-card { background: #111830; border: 1px solid #22315d; border-radius: 14px; padding: 14px; min-width: 0; }
    .nm-card .k { color: #93a4ce; font-size: 12px; text-transform: uppercase; letter-spacing: .06em; }
    .nm-card .v { font-size: 26px; font-weight: 700; margin-top: 4px; }
    .nm-section { background: #0f1630; border: 1px solid #22315d; border-radius: 16px; padding: 16px; margin-bottom: 18px; min-width: 0; }
    .nm-section h2 { margin: 0 0 10px; font-size: 18px; }
    .nm-grid2 { display: grid; grid-template-columns: minmax(0, 1fr) minmax(320px, 420px); gap: 16px; align-items: start; }
    .nm-kv { display: flex; justify-content: space-between; gap: 12px; padding: 7px 0; border-bottom: 1px dashed #22315d; }
    .nm-kv:last-child { border-bottom: 0; }
    .nm-kv span { color: #9fb0d8; }
    .nm-mono, code, pre { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
    .nm-pre { background: #090e1e; border: 1px solid #22315d; border-radius: 10px; padding: 10px; overflow: auto; max-height: 260px; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 12px; }
    .nm-table-wrap { overflow-x: auto; max-width: 100%; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #22315d; vertical-align: top; overflow-wrap: anywhere; }
    th { color: #93a4ce; font-weight: 600; font-size: 12px; text-transform: uppercase; letter-spacing: .04em; }
    tr.click { cursor: pointer; }
    tr.click:hover, tr.selected { background: #172346; }
    .nm-toolbar { display: grid; grid-template-columns: minmax(220px, 2fr) repeat(4, minmax(130px, 1fr)); gap: 10px; margin-bottom: 12px; }
    input, select, textarea, button { background: #0b1227; color: #e6ecff; border: 1px solid #2b3b68; border-radius: 9px; padding: 9px 10px; font: inherit; min-width: 0; }
    input:focus, select:focus, textarea:focus, button:focus { outline: 2px solid #4d7cff; outline-offset: 1px; }
    button { cursor: pointer; background: #2447a8; border-color: #3d68e0; font-weight: 600; }
    button.secondary { background: #172346; border-color: #2b3b68; }
    button:disabled { opacity: .5; cursor: not-allowed; }
    .nm-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    .nm-doclink { display: inline-block; border: 1px solid #3d68e0; background: #2447a8; color: #fff; border-radius: 9px; padding: 9px 12px; font-weight: 700; text-decoration: none; }
    .nm-doclink.secondary { background: #172346; border-color: #2b3b68; }
    .nm-pager { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between; margin-top: 10px; color: #9fb0d8; }
    .nm-detail { position: sticky; top: 14px; }
    .nm-detail h3 { margin: 0 0 6px; font-size: 20px; overflow-wrap: anywhere; }
    .nm-chip { display: inline-block; border: 1px solid #2b3b68; border-radius: 999px; padding: 3px 8px; margin: 0 6px 6px 0; font-size: 12px; color: #c8d6ff; }
    .nm-list { display: flex; flex-direction: column; gap: 10px; }
    .nm-desc { color: #c8d6ff; margin: 8px 0; overflow-wrap: anywhere; }
    .nm-admin-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(280px, 1fr); gap: 14px; }
    .nm-field { display: flex; flex-direction: column; gap: 5px; margin-bottom: 10px; color: #b8c7ec; font-size: 13px; }
    .nm-note { color: #9fb0d8; font-size: 12px; margin: 6px 0 0; }
    .nm-footer { color: #7f91bd; font-size: 12px; margin-top: 16px; }
    @media (max-width: 980px) { .nm-grid2, .nm-admin-grid { grid-template-columns: 1fr; } .nm-detail { position: static; } .nm-toolbar { grid-template-columns: 1fr 1fr; } }
    @media (max-width: 620px) { .nm-app { padding: 14px; } .nm-toolbar { grid-template-columns: 1fr; } .nm-badges { justify-content: flex-start; } }
  `;

  return (
    <main className="nm-app">
      <style>{css}</style>

      <header className="nm-header">
        <div>
          <h1 className="nm-title">n0mit GestionBot -Ext · tableau de bord</h1>
          <p className="nm-sub">Commandes, santé des modules et administration protégée par audit.</p>
        </div>
        <div className="nm-badges">
          <span className="nm-badge">Panel v{DASHBOARD_VERSION}</span>
          <span className="nm-badge">Référentiel v1.0.0</span>
          <span className="nm-badge">Capture {COMMAND_CATALOG_GENERATED_AT}</span>
          <span className={'nm-badge ' + (managerOk ? 'ok' : managerHealth.loading ? '' : 'err')}>{managerHealth.loading ? 'Manager …' : managerOk ? 'Manager opérationnel' : 'Manager dégradé'}</span>
          <span className={'nm-badge ' + (alignment.aligned ? 'ok' : 'err')}>{alignment.aligned ? 'Compteurs alignés' : 'Compteurs à vérifier'}</span>
          <span className={'nm-badge ' + (managerState.loading ? '' : pilotage.available ? pilotage.suspendedLicences > 0 ? 'warn' : 'ok' : 'err')}>{managerState.loading ? 'Licences …' : pilotage.available ? pilotage.activeLicences + '/' + pilotage.total + ' licence(s) active(s)' : 'Licences indisponibles'}</span>
        </div>
      </header>

      <section className="nm-cards" aria-label="Compteurs du référentiel">
        <div className="nm-card"><div className="k">Commandes</div><div className="v">{summary.total}</div></div>
        <div className="nm-card"><div className="k">Slash</div><div className="v">{summary.slash}</div></div>
        <div className="nm-card"><div className="k">Implémentées</div><div className="v">{summary.byStatus.implemented}</div></div>
        <div className="nm-card"><div className="k">Aperçu</div><div className="v">{summary.byStatus.preview}</div></div>
        <div className="nm-card"><div className="k">À venir</div><div className="v">{summary.byStatus.planned}</div></div>
        <div className="nm-card"><div className="k">Modules</div><div className="v">{moduleRows.length}</div></div>
      </section>

      <section className="nm-section" aria-label="Santé et modules">
        <h2>Santé & modules</h2>
        <div className="nm-grid2">
          <div>
            <div className="nm-kv"><span>Manager</span><strong>{managerHealth.loading ? '…' : textValue(managerBody?.state, managerOk ? 'ok' : 'injoignable')}</strong></div>
            <div className="nm-kv"><span>Version bot réelle</span><strong>{deployment.bot.version}</strong></div>
            <div className="nm-kv"><span>Révision déployée</span><strong className="nm-mono">{deployment.bot.revision ?? '—'}</strong></div>
            <div className="nm-kv"><span>Démarrage bot</span><strong className="nm-mono">{deployment.bot.startedAt ?? '—'}</strong></div>
            <div className="nm-kv"><span>Version panneau</span><strong>{deployment.panel.version} · {deployment.panel.status}</strong></div>
            <div className="nm-kv"><span>Serveurs</span><strong>{textValue(managerBody?.guilds)}</strong></div>
            <div className="nm-kv"><span>Ping</span><strong>{typeof managerBody?.pingMs === 'number' ? managerBody.pingMs + ' ms' : '—'}</strong></div>
            <div className="nm-kv"><span>Modules coupés</span><strong>{managerView.cutCount}</strong></div>
            <div className="nm-kv"><span>Dernier heartbeat</span><strong className="nm-mono">{managerView.heartbeat ?? '—'}</strong></div>
            <div className="nm-kv"><span>API web</span><strong>{webHealth.loading ? '…' : webHealth.error ? webHealth.error : asRecord(webHealth.data)?.ready === false ? 'config incomplète' : textValue(asRecord(webHealth.data)?.status, 'ok')}</strong></div>
            {webHealth.error && <div className="nm-list" style={{ marginTop: 10 }}><div className="nm-badge err">{webHealth.error}</div></div>}
            {extractConfigIssues(webHealth.data).length > 0 && <div className="nm-list" style={{ marginTop: 10 }}>{extractConfigIssues(webHealth.data).map((item, index) => <div key={index} className="nm-badge warn">{item}</div>)}</div>}
            {managerView.errors.length > 0 && <div className="nm-list" style={{ marginTop: 10 }}>{managerView.errors.map((item, index) => <div key={index} className="nm-badge err">{item}</div>)}</div>}
          </div>
          <div>
            <div className="nm-table-wrap">
              <table>
                <thead><tr><th>Module</th><th>Cmd</th><th>Aperçu</th><th>À venir</th><th>État</th></tr></thead>
                <tbody>
                  {moduleRows.map((mod) => (
                    <tr key={mod.id}>
                      <td className="nm-mono">{mod.id}{mod.version ? ' · v' + mod.version : ''}<div className="nm-note">{mod.categories.slice(0, 3).join(', ')}{mod.categories.length > 3 ? '…' : ''}</div></td>
                      <td>{mod.commands}</td><td>{mod.preview}</td><td>{mod.planned}</td>
                      <td>{mod.error ? <span className="nm-badge err">{mod.error}</span> : mod.cut ? <span className="nm-badge warn">coupé</span> : <span className="nm-badge ok">{mod.source === 'live' ? 'actif · cut:false' : 'référencé'}</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="nm-note">Les modules sans état live détaillé sont affichés depuis le référentiel unique ; la colonne État reflète cut:false et les erreurs dès que le manager les expose.</p>
          </div>
        </div>
      </section>

      <section className="nm-section" aria-label="Pilotage des licences">
        <h2>Pilotage des licences</h2>
        {managerState.loading ? (
          <p className="nm-note">Chargement de l’état réel des licences…</p>
        ) : !pilotage.available ? (
          <div className="nm-list">
            <div className="nm-badge err">{managerState.error ?? pilotage.error ?? 'État des licences indisponible'}</div>
          </div>
        ) : (
          <>
            <div className="nm-actions" style={{ marginBottom: 12 }}>
              <span className="nm-badge">Bots {pilotage.total}</span>
              <span className="nm-badge ok">En ligne {pilotage.online}</span>
              <span className="nm-badge ok">Licences actives {pilotage.activeLicences}</span>
              <span className={'nm-badge ' + (pilotage.suspendedLicences > 0 ? 'warn' : '')}>Suspendues {pilotage.suspendedLicences}</span>
              <span className={'nm-badge ' + (pilotage.blockedLicences > 0 ? 'err' : '')}>Bloquées {pilotage.blockedLicences}</span>
            </div>
            <div className="nm-table-wrap">
              <table>
                <thead><tr><th>Bot</th><th>Plan</th><th>État bot</th><th>Licence</th><th>État licence</th><th>Motif / échéance</th></tr></thead>
                <tbody>
                  {pilotage.bots.map((bot) => (
                    <tr key={bot.id}>
                      <td><strong>{bot.name}</strong><div className="nm-note nm-mono">{bot.id}</div></td>
                      <td>{bot.plan}</td>
                      <td><span className={'nm-badge ' + (bot.online ? 'ok' : 'warn')}>{bot.status}</span></td>
                      <td className="nm-mono">{bot.licenceMasked}</td>
                      <td><span className={'nm-badge ' + (bot.licenceState.state === 'ACTIVE' ? 'ok' : bot.licenceState.allowed ? 'warn' : 'err')}>{bot.licenceState.state}</span></td>
                      <td><div>{bot.licenceState.reason || '—'}</div>{bot.licenceState.until && <div className="nm-note nm-mono">jusqu’au {bot.licenceState.until}</div>}<div className="nm-note">{bot.licenceState.message}</div></td>
                    </tr>
                  ))}
                  {pilotage.bots.length === 0 && <tr><td colSpan={6}>Aucun bot enregistré dans l’état réel.</td></tr>}
                </tbody>
              </table>
            </div>
            <p className="nm-note">Source : état réel du bot via /api/manager/state. Les clés de licence sont masquées (4 derniers caractères) ; les suspensions et révocations proviennent des champs de licence évalués par le bot.</p>
          </>
        )}
      </section>

      <section className="nm-section" aria-label="Automatisations">
        <h2>Automatisations</h2>
        {automations.loading ? (
          <p className="nm-note">Chargement de l’état des automatisations…</p>
        ) : !automationPanel.available ? (
          <div className="nm-badge err">{automations.error ?? automationPanel.error ?? 'Automatisations indisponibles'}</div>
        ) : (
          <div className="nm-grid2">
            <div>
              <div className="nm-kv"><span>Centre</span><strong>{automationPanel.title}</strong></div>
              <div className="nm-kv"><span>Actif</span><strong>{automationPanel.enabled ? 'oui' : 'non'}</strong></div>
              <div className="nm-kv"><span>Définitions chargées</span><strong>{automationPanel.automationsLoaded}</strong></div>
              <div className="nm-kv"><span>Événements reçus</span><strong>{automationPanel.status.eventsReceived}</strong></div>
              <div className="nm-kv"><span>Exécutions</span><strong>{automationPanel.status.executed}</strong></div>
              <div className="nm-kv"><span>Ignorés / échecs</span><strong>{automationPanel.status.skipped} / {automationPanel.status.failed}</strong></div>
              <div className="nm-kv"><span>Boucles bloquées</span><strong>{automationPanel.status.blockedLoops}</strong></div>
              <div className="nm-kv"><span>Dernier événement</span><strong className="nm-mono">{automationPanel.status.lastEventAt ?? '—'}</strong></div>
              <div className="nm-kv"><span>Dernière diffusion</span><strong className="nm-mono">{automationPanel.status.lastDispatchAt ?? '—'}</strong></div>
              <div className="nm-kv"><span>Dernière erreur</span><strong>{automationPanel.status.lastError ?? '—'}</strong></div>
              <div className="nm-kv"><span>Mis à jour</span><strong className="nm-mono">{automationPanel.updatedAt || '—'}</strong></div>
            </div>
            <div>
              {automationPanel.journal.length === 0 ? (
                <p className="nm-note">Aucune entrée de journal pour le moment.</p>
              ) : (
                <div className="nm-table-wrap">
                  <table>
                    <thead><tr><th>Automatisation</th><th>Statut</th><th>Détail</th></tr></thead>
                    <tbody>
                      {automationPanel.journal.slice(0, 5).map((entry) => (
                        <tr key={entry.id}>
                          <td><strong>{entry.automationName || entry.automationId}</strong><div className="nm-note nm-mono">{entry.automationId} · {entry.actionType}</div></td>
                          <td><span className={'nm-badge ' + (entry.status === 'ok' ? 'ok' : entry.status === 'failed' ? 'err' : 'warn')}>{entry.status}</span></td>
                          <td>{entry.detail || entry.error || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      <section className="nm-section" aria-label="Explorateur de commandes">
        <h2>Catalogue des commandes</h2>
        <p className="nm-note">La vue principale met en avant les fonctions de serveur ({visibilityCounts.primary}) ; les convertisseurs, le texte, les calculs et les jeux ({visibilityCounts.secondary}) restent accessibles en vue secondaire.</p>
        <div className="nm-toolbar">
          <input aria-label="Recherche multi-critères" placeholder="Rechercher : nom, alias, description, option…" value={query} onChange={(event) => setQuery(event.target.value)} />
          <select aria-label="Filtrer par visibilité" value={visibility} onChange={(event) => setVisibility(event.target.value as CommandVisibility | 'all')}>
            <option value="primary">Commandes principales ({visibilityCounts.primary})</option>
            <option value="secondary">Commandes secondaires ({visibilityCounts.secondary})</option>
            <option value="all">Tout le catalogue ({summary.total})</option>
          </select>
          <select aria-label="Filtrer par catégorie" value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="">Toutes catégories</option>
            {categories.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <select aria-label="Filtrer par permission" value={permission} onChange={(event) => setPermission(event.target.value as CommandPermissionLevel | '')}>
            <option value="">Toutes permissions</option>
            <option value="member">Membre ({summary.byPermission.member})</option>
            <option value="moderator">Modérateur ({summary.byPermission.moderator})</option>
            <option value="admin">Administrateur ({summary.byPermission.admin})</option>
            <option value="owner">Propriétaire ({summary.byPermission.owner})</option>
          </select>
          <select aria-label="Filtrer par module" value={moduleId} onChange={(event) => setModuleId(event.target.value)}>
            <option value="">Tous modules</option>
            {modules.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <select aria-label="Filtrer par statut" value={status} onChange={(event) => setStatus(event.target.value as CommandStatus | '')}>
            <option value="">Tous statuts</option>
            <option value="implemented">Implémentée</option>
            <option value="preview">Aperçu</option>
            <option value="planned">À venir</option>
          </select>
        </div>
        <div className="nm-actions" style={{ marginBottom: 12 }}>
          <span className="nm-badge">{filtered.length} résultat(s)</span>
          <span className="nm-badge">Page {safePage + 1}/{pageCount}</span>
          <button className="secondary" type="button" onClick={resetFilters}>Réinitialiser les filtres</button>
        </div>

        <div className="nm-grid2">
          <div style={{ minWidth: 0 }}>
            <div className="nm-table-wrap">
              <table>
                <thead><tr><th>Commande</th><th>Catégorie</th><th>Permission</th><th>Module</th><th>Statut</th></tr></thead>
                <tbody>
                  {visible.map((entry) => (
                    <tr key={entry.name} className={'click' + (selected?.name === entry.name ? ' selected' : '')} onClick={() => setSelected(entry)}>
                      <td><strong className="nm-mono">/{entry.name}</strong><div className="nm-note">{entry.description}</div></td>
                      <td>{entry.category}</td>
                      <td>{permissionLabel(entry.permissionLevel)}</td>
                      <td className="nm-mono">{entry.module}</td>
                      <td><span className={'nm-badge ' + (entry.status === 'implemented' ? 'ok' : entry.status === 'preview' ? 'warn' : '')}>{statusLabel(entry.status)}</span></td>
                    </tr>
                  ))}
                  {visible.length === 0 && <tr><td colSpan={5}>Aucune commande ne correspond à ces critères.</td></tr>}
                </tbody>
              </table>
            </div>
            <div className="nm-pager">
              <span>{filtered.length} commande(s) filtrée(s) sur {summary.total}</span>
              <div className="nm-actions">
                <button className="secondary" type="button" disabled={safePage <= 0} onClick={() => setPage(Math.max(0, safePage - 1))}>← Précédent</button>
                <button className="secondary" type="button" disabled={safePage >= pageCount - 1} onClick={() => setPage(Math.min(pageCount - 1, safePage + 1))}>Suivant →</button>
              </div>
            </div>
          </div>

          <aside className="nm-card nm-detail" aria-label="Fiche détaillée de la commande">
            {selected ? (
              <div>
                <h3 className="nm-mono">/{selected.name}</h3>
                <div>
                  <span className="nm-chip">{selected.category}</span>
                  <span className="nm-chip">{permissionLabel(selected.permissionLevel)} · {selected.permissionLabel}</span>
                  <span className="nm-chip">{statusLabel(selected.status)}</span>
                  <span className="nm-chip nm-mono">{selected.module}</span>
                  <span className="nm-chip">slash {selected.slash ? 'oui' : 'non'}</span>
                </div>
                <p className="nm-desc">{selected.description}</p>
                <div className="nm-kv"><span>Usage</span><code>{selected.usage}</code></div>
                <div className="nm-kv"><span>Alias</span><span className="nm-mono">{selected.aliases.length ? selected.aliases.join(', ') : 'aucun'}</span></div>
                <div className="nm-kv"><span>Bits permission</span><span className="nm-mono">{selected.permissionBits ?? '—'}</span></div>
                <h4 style={{ marginBottom: 4 }}>Options</h4>
                {selected.options.length ? (
                  <div className="nm-list">
                    {selected.options.map((option) => (
                      <div key={option.name} className="nm-card" style={{ padding: 9 }}>
                        <strong className="nm-mono">{option.name}</strong> <span className="nm-badge">{option.type ?? 'option'}</span> <span className="nm-badge">{option.required ? 'obligatoire' : 'facultatif'}</span>
                        <div className="nm-note">{option.description ?? '—'}</div>
                      </div>
                    ))}
                  </div>
                ) : <p className="nm-note">Aucune option : commande directe.</p>}
              </div>
            ) : (
              <div>
                <h3>Fiche commande</h3>
                <p className="nm-note">Sélectionne une ligne pour afficher catégorie, module, permission, statut, alias, usage et options. Aucun panneau ne se superpose à la liste.</p>
              </div>
            )}
          </aside>
        </div>
      </section>

      <section className="nm-section" aria-label="Extensions par serveur">
        <h2>Extensions par serveur</h2>
        <p className="nm-note">État persisté par bot et serveur, essai unique de 7 jours, quotas Free/Premium stricts. Déclarer, autoriser, ajouter, activer, désactiver, isoler, essayer puis retirer une extension à la demande exigent une clé owner/manager disposant du scope extensions.manage ; les extensions installées par défaut sont protégées du retrait et chaque mutation est journalisée. Les secrets ne sont jamais renvoyés au navigateur. Une erreur fournisseur est isolée sans interrompre le bot.</p>
        <div className="nm-admin-grid" style={{ marginBottom: 12 }}>
          <label className="nm-field">Bot (botId)
            <input value={extensionBotId} onChange={(event) => setExtensionBotId(event.target.value)} placeholder="identifiant du bot" />
          </label>
          <label className="nm-field">Serveur (guildId)
            <input value={adminGuild} onChange={(event) => setAdminGuild(event.target.value)} placeholder="identifiant du serveur" />
          </label>
        </div>
        <div className="nm-actions" style={{ marginBottom: 12 }}>
          <button type="button" disabled={extensionBusy || !adminKey.trim()} onClick={() => { setExtensionNotice(null); void loadExtensions(); }}>{extensionBusy ? 'Traitement…' : 'Charger les extensions'}</button>
        </div>
        {extensionsState.error && <div className="nm-badge err" role="alert">{extensionsState.error}</div>}
        {extensionNotice && <div className="nm-badge ok" role="status">{extensionNotice}</div>}
        {!extensionView ? (
          <p className="nm-note">Aucun état chargé. Renseigne la clé admin, le botId et le guildId puis clique sur « Charger les extensions ».</p>
        ) : (
          <>
            <div className="nm-actions" style={{ marginBottom: 10 }}>
              <span className="nm-badge">Plan {extensionView.plan}</span>
              <span className="nm-badge">Quota utilisé {extensionView.quota.used}</span>
              <span className="nm-badge">{extensionView.quota.limit == null ? 'illimité' : 'limite ' + extensionView.quota.limit}</span>
              {extensionView.quota.remaining !== null && <span className="nm-badge">restant {extensionView.quota.remaining}</span>}
              <span className="nm-badge">{extensionView.quota.premium ? 'Premium' : 'Free'}</span>
              <span className="nm-badge">{extensionView.totals.total} extension(s)</span>
              <span className="nm-badge ok">{extensionView.totals.active} active(s)</span>
              {extensionView.totals.trialsActive > 0 && <span className="nm-badge warn">{extensionView.totals.trialsActive} essai(s) actif(s)</span>}
              {extensionView.totals.providerErrors > 0 && <span className="nm-badge err">{extensionView.totals.providerErrors} erreur(s) fournisseur</span>}
            </div>
            <div className="nm-table-wrap">
              <table>
                <thead><tr><th>Extension</th><th>Statut</th><th>Activation</th><th>Essai</th><th>Santé / isolation</th><th>Actions owner/manager</th></tr></thead>
                <tbody>
                  {extensionView.extensions.map((entry) => (
                    <tr key={entry.id}>
                      <td>
                        <strong>{entry.name}</strong>
                        <div className="nm-note nm-mono">{entry.id}</div>
                        {entry.description && <div className="nm-note">{entry.description}</div>}
                        <div className="nm-actions">
                          {entry.free && <span className="nm-badge">gratuite</span>}
                          {entry.quotaExempt && <span className="nm-badge">hors quota</span>}
                        </div>
                      </td>
                      <td><span className={'nm-badge ' + entry.tone}>{entry.statusLabel}</span></td>
                      <td>{entry.active ? <span className="nm-badge ok">active</span> : <span className="nm-badge warn">inactive</span>}</td>
                      <td>
                        {entry.trial.active ? <span className="nm-badge ok">actif jusqu’au {entry.trial.expiresAt ?? '—'}</span>
                          : entry.trial.used ? <span className="nm-badge">déjà utilisé</span>
                          : entry.trialBlockedByQuota ? <span className="nm-badge warn">quota atteint</span>
                          : <span className="nm-note">disponible</span>}
                      </td>
                      <td>
                        <span className={'nm-badge ' + (entry.providerError ? entry.health.isolated ? 'err' : 'warn' : entry.health.status === 'healthy' ? 'ok' : '')}>{entry.health.label}</span>
                        {entry.providerError && entry.health.isolated && <span className="nm-badge err">isolée</span>}
                        {(entry.health.totalCalls > 0 || entry.health.failures > 0) && <div className="nm-note">appels {entry.health.totalCalls} · échecs {entry.health.failures} · cumul {entry.health.totalFailures}</div>}
                        {entry.health.lastError && <div className="nm-note" title={entry.health.lastError}>{entry.health.lastError.slice(0, 140)}</div>}
                      </td>
                      <td>
                        <div className="nm-actions">
                          {entry.canDeclare && <button className="secondary" type="button" disabled={extensionBusy} onClick={() => { void runExtensionAction(entry.id, 'declare'); }}>Déclarer</button>}
                          {entry.canInstall && <button type="button" disabled={extensionBusy} onClick={() => { void runExtensionAction(entry.id, 'install'); }}>Ajouter</button>}
                          {entry.canAuthorize && <button type="button" disabled={extensionBusy} onClick={() => { void runExtensionAction(entry.id, 'validate'); }}>Autoriser</button>}
                          {entry.installed && <button className="secondary" type="button" disabled={extensionBusy || !entry.canToggle} onClick={() => { void runExtensionAction(entry.id, entry.active ? 'disable' : 'enable'); }}>{entry.active ? 'Désactiver' : entry.health.status === 'disabled' ? 'Réactiver' : 'Activer'}</button>}
                          {entry.installed && <button className="secondary" type="button" disabled={extensionBusy || !entry.canIsolate} onClick={() => { void runExtensionAction(entry.id, 'isolate'); }}>{entry.providerError && entry.health.isolated ? 'Isolée' : 'Isoler'}</button>}
                          {entry.canTrial && <button type="button" disabled={extensionBusy} onClick={() => { void runExtensionAction(entry.id, 'trial'); }}>Essayer 7 jours</button>}
                          {entry.canUninstall && <button className="secondary" type="button" disabled={extensionBusy} onClick={() => { void runExtensionAction(entry.id, 'uninstall'); }}>Retirer</button>}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {extensionView.extensions.length === 0 && <tr><td colSpan={6}>Aucune extension exposée.</td></tr>}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      <section className="nm-section" aria-label="Documentation Blacklist n0mit API">
        <h2>Blacklist n0mit API · documentation</h2>
        <p className="nm-note">Extension proposée et fortement recommandée à l’arrivée sur un serveur, activée par défaut dans le catalogue. Documentation complète administrateurs et partenaires : règles de signalement avec preuves images, sécurité HMAC et nonce, interdiction d’ajout direct par API, validation réservée au panneau admin et RGPD. Aucun secret n’est affiché. Désactivation explicite dans la section Extensions par serveur ci-dessus.</p>
        <div className="nm-actions">
          <a className="nm-doclink" href="/blacklist-doc" target="_blank" rel="noopener noreferrer">Ouvrir la documentation</a>
          <a className="nm-doclink secondary" href="/blacklist-doc/print" target="_blank" rel="noopener noreferrer">Version imprimable / PDF</a>
        </div>
      </section>

      <section className="nm-section" aria-label="Administration protégée">
        <h2>Administration protégée</h2>
        <p className="nm-note">La clé admin n’est jamais stockée ni affichée : elle est envoyée uniquement dans l’en-tête Authorization de cette requête. Les sorties sont masquées avant affichage.</p>
        <div className="nm-admin-grid">
          <div>
            <label className="nm-field">Clé admin (Bearer)
              <input type="password" autoComplete="off" spellCheck={false} value={adminKey} onChange={(event) => setAdminKey(event.target.value)} placeholder="Saisir la clé admin…" />
            </label>
            <label className="nm-field">Action
              <select value={adminAction} onChange={(event) => setAdminAction(event.target.value as ManagerAction)}>
                <option value="bot.restart">bot.restart</option>
                <option value="bot.stop">bot.stop</option>
                <option value="module.toggle">module.toggle</option>
                <option value="guild.config.update">guild.config.update</option>
                <option value="licence.suspend">licence.suspend</option>
                <option value="licence.resume">licence.resume</option>
                <option value="key.revoke">key.revoke</option>
              </select>
            </label>
            <div className="nm-admin-grid" style={{ gap: 10 }}>
              <label className="nm-field">Cible
                <input value={adminTarget} onChange={(event) => setAdminTarget(event.target.value)} placeholder="module, bot ou clé" />
              </label>
              <label className="nm-field">Serveur (guildId)
                <input value={adminGuild} onChange={(event) => setAdminGuild(event.target.value)} placeholder="optionnel" />
              </label>
            </div>
            <label className="nm-field">Métadonnées JSON
              <textarea rows={4} value={adminMetadata} onChange={(event) => setAdminMetadata(event.target.value)} spellCheck={false} />
            </label>
            <div className="nm-actions">
              <button type="button" disabled={adminBusy || !adminKey.trim()} onClick={() => { void runAdminAction(); }}>{adminBusy ? 'Traitement…' : 'Exécuter l’action'}</button>
              <button className="secondary" type="button" disabled={adminBusy || !adminKey.trim()} onClick={() => { void loadAudit(); }}>Lire l’audit</button>
            </div>
            {adminResult && <pre className={'nm-pre ' + (adminResult.ok ? '' : 'nm-badge err')} style={{ marginTop: 10 }}>{adminResult.text}</pre>}
          </div>
          <div>
            <h4 style={{ marginTop: 0 }}>Dernières entrées d’audit (masquées)</h4>
            {auditEntries.length ? auditEntries.map((entry, index) => <pre key={index} className="nm-pre">{prettySafe(entry)}</pre>) : <p className="nm-note">Aucune entrée chargée. Utilise « Lire l’audit » avec une clé disposant de audit.read.</p>}
            <h4 style={{ marginTop: 16 }}>Événements plateforme (corrélation)</h4>
            {platformEvents.length ? platformEvents.map((event, index) => <pre key={index} className="nm-pre">{prettySafe(event)}</pre>) : <p className="nm-note">Aucun événement chargé. Chaque mutation admin produit un PlatformEvent corrélé et masqué.</p>}
          </div>
        </div>
      </section>

      <footer className="nm-footer">
        APIs : <code>/api/health</code> · <code>/api/manager/health</code> · <code>/api/manager/state</code> · <code>/api/manager/actions</code> · <code>/api/manager/extensions</code> · <code>/api/manager/live</code> · <code>/api/automations</code> · <code>/api/oauth/start</code> · <code>/api/oauth/callback</code>
      </footer>
    </main>
  );
}
