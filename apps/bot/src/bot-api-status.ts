/**
 * V2-98/V2-99 - etat des API du bot pour les administrateurs.
 * Sortie bornee et masquee : aucune cle, aucun token, aucun appel externe.
 * V2-99 : date et resultat du dernier test (Tester IA / Tester Blacklist) et coffre de cle Blacklist.
 */
import { redactSecrets } from '@nomite/core';
import { loadStoredAiConfig, type AiPrismaLike } from './ai-assistant';
import { loadPrismaBlacklistGuardState, type BlacklistPrismaLike } from './blacklist-antiraid';
import type { ExtensionRuntime, ExtensionScope } from './extension-registry';
import { listExtensionLifecycle, type ExtensionAdminPrismaLike } from './extension-lifecycle';
import { emptyApiTestLog, loadApiTestLog, loadBlacklistVaultRecord, type ApiTestLog, type ApiTestRecord } from './api-key-admin';
import { appEmojiPrefix } from './app-emoji-views';

export const BOT_API_TEXT_MAX = 1800;

export interface BotApiStatus {
  ai: { enabled: boolean; configured: boolean; provider: string; model: string; keyMasked: string } | null;
  blacklist: { enabled: boolean; entries: number; apiConfigured: boolean; keyMasked: string; hmacConfigured: boolean } | null;
  extensions: { installed: number; active: number; unavailable: number };
  /** V2-99 : dernier test enregistre par cible, horodate et borne, sans secret. */
  lastTests?: ApiTestLog;
}

function mask(value: unknown, max = 80): string {
  return redactSecrets(String(value ?? '').replace(/[\r\n\t]+/g, ' ').trim()).slice(0, max);
}

export async function collectBotApiStatus(runtime: ExtensionRuntime, prisma: AiPrismaLike & BlacklistPrismaLike & ExtensionAdminPrismaLike, scope: ExtensionScope): Promise<BotApiStatus> {
  const [entries, ai, blacklist, lastTests, blacklistVault] = await Promise.all([
    listExtensionLifecycle(runtime, prisma, scope).catch(() => []),
    loadStoredAiConfig(prisma, scope.botId, scope.guildId).catch(() => null),
    loadPrismaBlacklistGuardState(prisma, scope.botId, scope.guildId).catch(() => null),
    loadApiTestLog(prisma as unknown as Parameters<typeof loadApiTestLog>[0], scope.botId, scope.guildId).catch(() => emptyApiTestLog()),
    loadBlacklistVaultRecord(prisma as unknown as Parameters<typeof loadBlacklistVaultRecord>[0]).catch(() => null),
  ]);
  return {
    ai: ai ? {
      enabled: ai.enabled === true,
      configured: Boolean(ai.apiKeyEncrypted),
      provider: mask(ai.provider),
      model: mask(ai.model),
      keyMasked: mask(ai.apiKeyMasked || (ai.apiKeyEncrypted ? 'cle configuree' : 'aucune cle')),
    } : null,
    blacklist: blacklist ? {
      enabled: blacklist.enabled === true,
      entries: Array.isArray(blacklist.entries) ? blacklist.entries.length : 0,
      apiConfigured: Boolean(blacklistVault),
      keyMasked: blacklistVault ? mask(blacklistVault.apiKeyMasked || '****') : 'non exposee',
      hmacConfigured: false,
    } : null,
    extensions: {
      installed: entries.filter((entry) => entry.installed).length,
      active: entries.filter((entry) => entry.active).length,
      unavailable: entries.filter((entry) => entry.unavailable).length,
    },
    lastTests: lastTests ?? emptyApiTestLog(),
  };
}

function lastTestLabel(last: ApiTestRecord | null | undefined): string {
  if (!last) return 'aucun test enregistre';
  const summary = mask(last.summary, 100);
  return (last.ok ? 'OK' : 'echec') + ' le ' + mask(last.at, 40) + (summary ? ' - ' + summary : '');
}

export function botApiStatusText(status: BotApiStatus): string {
  const lines = [appEmojiPrefix('administration') + 'Etat des API du bot', ''];
  const aiPrefix = appEmojiPrefix('outils');
  if (!status.ai) lines.push(aiPrefix + 'IA BYOK : indisponible (lecture impossible)');
  else if (!status.ai.enabled) lines.push(aiPrefix + 'IA BYOK : desactivee (opt-in)');
  else if (!status.ai.configured) lines.push(aiPrefix + 'IA BYOK : activee mais cle absente');
  else lines.push(aiPrefix + 'IA BYOK : active, ' + status.ai.provider + ' / ' + status.ai.model + ', cle ' + status.ai.keyMasked);
  const vaultBlacklist = status.blacklist && status.blacklist.apiConfigured ? ', cle geree ' + status.blacklist.keyMasked : '';
  const blacklistPrefix = appEmojiPrefix('moderation');
  if (!status.blacklist) lines.push(blacklistPrefix + 'Blacklist : indisponible (lecture impossible)');
  else lines.push(blacklistPrefix + 'Blacklist : ' + (status.blacklist.enabled ? 'active' : 'desactivee') + ', ' + status.blacklist.entries + ' entree(s)' + vaultBlacklist);
  lines.push(appEmojiPrefix('administration') + 'Extensions : ' + status.extensions.active + ' active(s) / ' + status.extensions.installed + ' installee(s), ' + status.extensions.unavailable + ' indisponible(s)');
  const tests = status.lastTests;
  lines.push(appEmojiPrefix('outils') + 'Dernier test IA : ' + lastTestLabel(tests?.ai));
  lines.push(appEmojiPrefix('moderation') + 'Dernier test Blacklist : ' + lastTestLabel(tests?.blacklist));
  lines.push('', 'Aucun secret affiche. Les tests sont des controles de configuration locaux, sans appel externe.');
  return lines.join('\n').slice(0, BOT_API_TEXT_MAX);
}

/** Controle de configuration borne, sans appel fournisseur ni ecriture. */
export function botApiCheckText(status: BotApiStatus, action: 'ai' | 'blacklist'): string {
  if (action === 'ai') {
    if (!status.ai) return 'Test IA : etat indisponible.';
    if (!status.ai.enabled) return 'Test IA : desactivee, aucun test lance.';
    if (!status.ai.configured) return 'Test IA : cle BYOK absente, configuration incomplete.';
    return 'Test IA : configuration complete (' + status.ai.provider + ' / ' + status.ai.model + '), aucun appel externe effectue.';
  }
  if (!status.blacklist) return 'Test Blacklist : etat indisponible.';
  return 'Test Blacklist : ' + (status.blacklist.enabled ? 'active' : 'desactivee') + ', lecture d etat OK, ' + status.blacklist.entries + ' entree(s).';
}

/** V2-99 : resultat structure du controle, destine a etre horodate dans l etat expose. */
export function botApiCheckResult(status: BotApiStatus, action: 'ai' | 'blacklist'): { ok: boolean; text: string } {
  const text = botApiCheckText(status, action);
  if (action === 'ai') return { ok: Boolean(status.ai && status.ai.enabled && status.ai.configured), text };
  return { ok: Boolean(status.blacklist && status.blacklist.enabled), text };
}
