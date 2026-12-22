import { describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('@nomite/database', () => ({ prisma: new Proxy({}, { get: () => ({ findMany: vi.fn(async () => []), findUnique: vi.fn(async () => null), findFirst: vi.fn(async () => null), create: vi.fn(async () => ({})), upsert: vi.fn(async () => ({})), update: vi.fn(async () => ({})), delete: vi.fn(async () => true), deleteMany: vi.fn(async () => ({ count: 0 })), count: vi.fn(async () => 0) }) }), sanctionEvents: { on: () => {} } }));

import {
  AI_EXECUTABLE_ACTIONS,
  AI_LIMITS,
  AI_MEMORY_LIMITS,
  AiMentionMemory,
  AiProposalQueue,
  buildMentionMessages,
  defaultStoredAiConfig,
  executeApprovedAiProposal,
  handleAiAdminRequest,
  isExecutableAiAction,
  redactForMemory,
  sanitizeAiText,
  type AiPrismaLike,
  type AiProposalActor,
  type AiProposalEntry,
  type AiRuntime,
} from './ai-assistant';
import { CHANGELOG, VERSION } from './changelog';
import { REGISTRY, SLASH_JSON } from './commands';
import { planSlashSync } from './slash-sync';

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8');

function auditPrisma() {
  const audits: any[] = [];
  const prisma = {
    auditLog: { create: async (args: any) => { audits.push(args); return {}; } },
  };
  return { audits, prisma: prisma as unknown as AiPrismaLike };
}

const guilds = [{ botId: 'bot-1', botName: 'Bot', guildId: 'guild-1', guildName: 'Serveur test', memberCount: 10 }];
const staff: AiProposalActor = { userId: 'staff-1', canManageChannels: false, supportRoleId: 'role-support', roleIds: ['role-support'] };
const admin: AiProposalActor = { userId: 'admin-1', canManageChannels: true };
const action = { kind: 'ticket_reply' as const, text: 'Reponse proposee et verifiee' };

function approvedQueue(actionText = action.text) {
  const queue = new AiProposalQueue(() => 1000);
  const proposed = queue.propose({ botId: 'bot-1', guildId: 'guild-1', ticketId: 't1', action: { kind: 'ticket_reply', text: actionText }, actor: staff });
  if (!proposed.ok) throw new Error('proposal refusee');
  const approved = queue.approve(proposed.entry.id, staff, true);
  if (!approved.ok) throw new Error('approval refusee');
  return { queue, id: proposed.entry.id };
}

describe('V2-92 execution IA bornee et memoire courte', () => {
  it('borne la memoire de mentions en TTL, nombre de messages, taille et exclut les secrets', () => {
    let now = 1000;
    const memory = new AiMentionMemory(() => now, false);
    const key = memory.key('bot-1', 'guild-1', 'channel-1');
    const other = memory.key('bot-1', 'guild-1', 'channel-2');
    memory.remember(key, 'user', 'token=abc123456 gsk_test_secret_1234567890abcdef Bearer abc.def.ghi NT-ABCD-1234-EF56-7890');
    const first = memory.history(key);
    expect(first).toHaveLength(1);
    expect(first[0]!.content).not.toContain('abc123456');
    expect(first[0]!.content).not.toContain('gsk_test_secret');
    expect(first[0]!.content).not.toContain('NT-ABCD');
    expect(first[0]!.content).toContain('[masque]');
    expect(memory.history(other)).toHaveLength(0);
    for (let i = 0; i < 12; i += 1) memory.remember(key, i % 2 === 0 ? 'user' : 'assistant', 'message-' + i + '-' + 'x'.repeat(400));
    const bounded = memory.history(key);
    expect(bounded.length).toBeLessThanOrEqual(AI_MEMORY_LIMITS.maxMessages);
    expect(bounded[bounded.length - 1]!.content).toContain('message-11');
    expect(bounded.every((m) => m.content.length <= AI_MEMORY_LIMITS.maxContent)).toBe(true);
    expect(redactForMemory('api_key: super-secret-value')).not.toContain('super-secret-value');
    now += AI_MEMORY_LIMITS.ttlMs + 1;
    expect(memory.history(key)).toHaveLength(0);
  });

  it('tronque le contexte memoire et place l historique avant la question courante', () => {
    const cfg = defaultStoredAiConfig();
    const history = Array.from({ length: 8 }, (_, i) => ({ role: 'user' as const, content: 'contexte-' + i + '-' + 'y'.repeat(300), at: i }));
    const messages = buildMentionMessages(cfg, { guildName: 'G', channelName: 'C', authorName: 'A', question: 'Question actuelle' }, history);
    expect(messages[0]!.role).toBe('system');
    const current = messages[messages.length - 1]!;
    expect(current.content).toContain('Question actuelle');
    const historyMessages = messages.slice(1, -1);
    expect(historyMessages.length).toBeGreaterThan(0);
    expect(historyMessages.length).toBeLessThanOrEqual(AI_MEMORY_LIMITS.maxMessages);
    const total = historyMessages.reduce((n, m) => n + m.content.length, 0);
    expect(total).toBeLessThanOrEqual(AI_MEMORY_LIMITS.maxContextChars);
    expect(messages.some((m) => m.content.includes('@everyone'))).toBe(false);
    expect(buildMentionMessages(cfg, { guildName: 'G', channelName: 'C', authorName: 'A', question: '@everyone test' })[1]!.content).not.toContain('@everyone');
  });

  it('execute uniquement une proposition approuvee avec confirmation et audit dedie sans secret', async () => {
    const { queue, id } = approvedQueue();
    const runtime: AiRuntime = { aiGuilds: () => guilds, aiExecuteProposal: vi.fn(async () => ({ ok: true, ticketId: 't1' })) };
    const audit = auditPrisma();
    expect(runtime.aiExecuteProposal).not.toHaveBeenCalled();
    const missingConfirm = await executeApprovedAiProposal({ queue, id, approver: staff, confirm: false, runtime, prisma: audit.prisma });
    expect(missingConfirm.status).toBe(400);
    expect(missingConfirm.body.code).toBe('confirmation_required');
    expect(runtime.aiExecuteProposal).not.toHaveBeenCalled();
    const result = await executeApprovedAiProposal({ queue, id, approver: staff, confirm: true, runtime, prisma: audit.prisma });
    expect(result.status).toBe(200);
    expect(result.body.executed).toBe(true);
    expect(runtime.aiExecuteProposal).toHaveBeenCalledTimes(1);
    const entry = queue.get(id)!;
    expect(entry.executed).toBe(true);
    expect(entry.executedBy).toBe('staff-1');
    expect(entry.executedAt).toBe(1000);
    expect(audit.audits).toHaveLength(1);
    expect(audit.audits[0].data.action).toBe('admin.ai.proposal.execute');
    expect(audit.audits[0].data.details.outcome).toBe('executed');
    expect(JSON.stringify(audit.audits[0])).not.toContain(action.text);
    const again = await executeApprovedAiProposal({ queue, id, approver: staff, confirm: true, runtime, prisma: audit.prisma });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('already_executed');
    expect(runtime.aiExecuteProposal).toHaveBeenCalledTimes(1);
    expect(audit.audits).toHaveLength(2);
    expect(audit.audits[1].data.details.outcome).toBe('refused');
  });

  it('refuse une proposition non approuvee, sans permission ou hors perimetre et recontrole la cible', async () => {
    const pending = new AiProposalQueue(() => 1000);
    const proposed = pending.propose({ botId: 'bot-1', guildId: 'guild-1', ticketId: 't1', action, actor: staff });
    if (!proposed.ok) throw new Error('proposal');
    const runtime: AiRuntime = { aiGuilds: () => guilds, aiExecuteProposal: vi.fn(async () => ({ ok: true })) };
    const audit = auditPrisma();
    const notApproved = await executeApprovedAiProposal({ queue: pending, id: proposed.entry.id, approver: staff, confirm: true, runtime, prisma: audit.prisma });
    expect(notApproved.status).toBe(409);
    expect(notApproved.body.code).toBe('invalid_state');
    expect(runtime.aiExecuteProposal).not.toHaveBeenCalled();

    const one = approvedQueue();
    const lostRole: AiProposalActor = { userId: 'staff-1', canManageChannels: false, supportRoleId: 'role-support', roleIds: [] };
    const refused = await executeApprovedAiProposal({ queue: one.queue, id: one.id, approver: lostRole, confirm: true, runtime, prisma: audit.prisma });
    expect(refused.status).toBe(403);
    expect(refused.body.code).toBe('missing_permission');
    expect(runtime.aiExecuteProposal).not.toHaveBeenCalled();
    expect(audit.audits[audit.audits.length - 1].data.details.code).toBe('missing_permission');

    const two = approvedQueue();
    const targetRuntime: AiRuntime = { aiGuilds: () => guilds, aiExecuteProposal: vi.fn(async () => ({ ok: false, code: 'missing_target_permission', message: 'permission cible absente' })) };
    const targetRefused = await executeApprovedAiProposal({ queue: two.queue, id: two.id, approver: admin, confirm: true, runtime: targetRuntime, prisma: audit.prisma });
    expect(targetRefused.status).toBe(403);
    expect(targetRefused.body.code).toBe('missing_target_permission');
    expect(targetRefused.body.executed).toBe(false);
    expect(two.queue.get(two.id)!.executed).toBe(false);
    expect(audit.audits[audit.audits.length - 1].data.details.outcome).toBe('refused');

    expect(AI_EXECUTABLE_ACTIONS).toEqual(['ticket_reply']);
    expect(isExecutableAiAction({ kind: 'ban_member' as any, text: 'x' })).toBe(false);
    expect(isExecutableAiAction({ kind: 'ticket_reply', text: '   ' })).toBe(false);
    const unsafeQueue = {
      get: () => ({ id: 'aip-x', botId: 'bot-1', guildId: 'guild-1', ticketId: 't1', action: { kind: 'ban_member', text: 'x' }, status: 'approved', createdAt: 1, expiresAt: 2, requestedBy: 'staff-1', decidedBy: 'staff-1', decidedAt: 1, executed: false, executedBy: null, executedAt: null } as unknown as AiProposalEntry),
      markExecuted: vi.fn(),
    } as unknown as AiProposalQueue;
    const unsafe = await executeApprovedAiProposal({ queue: unsafeQueue, id: 'aip-x', approver: admin, confirm: true, runtime, prisma: audit.prisma });
    expect(unsafe.status).toBe(403);
    expect(unsafe.body.code).toBe('action_not_allowed');
    expect(runtime.aiExecuteProposal).not.toHaveBeenCalled();
    expect((unsafeQueue as any).markExecuted).not.toHaveBeenCalled();
  });

  it('expose la route admin execute avec session/CSRF existants et sans execution automatique', async () => {
    const { queue, id } = approvedQueue();
    const runtime: AiRuntime = { aiGuilds: () => guilds, aiExecuteProposal: vi.fn(async () => ({ ok: true, ticketId: 't1' })) };
    const audit = auditPrisma();
    expect(runtime.aiExecuteProposal).not.toHaveBeenCalled();
    const missing = await handleAiAdminRequest({ method: 'POST', path: '/api/admin/ai/proposals/execute', readBody: async () => ({ id }), runtime, prisma: audit.prisma, queue });
    expect(missing!.status).toBe(400);
    expect(runtime.aiExecuteProposal).not.toHaveBeenCalled();
    const ok = await handleAiAdminRequest({ method: 'POST', path: '/api/admin/ai/proposals/execute', readBody: async () => ({ id, confirm: true }), runtime, prisma: audit.prisma, queue });
    expect(ok!.status).toBe(200);
    expect(ok!.body.executed).toBe(true);
    expect(runtime.aiExecuteProposal).toHaveBeenCalledTimes(1);
    const http = read('apps/bot/src/http.ts');
    expect(http).toContain("path.startsWith('/api/admin/ai/')");
    expect(http).toContain('handleAiAdminRequest');
    const panel = read('apps/bot/src/ai-assistant-panel.ts');
    expect(panel).toContain('iaExecute');
    expect(panel).toContain('/api/admin/ai/proposals/execute');
    const bots = read('apps/bot/src/bots.ts');
    expect(bots).toContain('aiExecuteProposal');
    expect(bots).toContain('AI_MENTION_MEMORY.key');
    expect(bots).toContain('AI_MENTION_MEMORY.remember');
    expect(bots).toContain('missing_target_permission');
  });

  it('conserve slash 435/223/23, 25 migrations et publie 0.3.29', () => {
    expect(VERSION).toBe('0.3.30');
    expect(VERSION).toBe(CHANGELOG[0]?.version);
    expect(CHANGELOG.find((entry) => entry.version === '0.3.27')?.points.join(' ')).toContain('BYOK');
    expect(CHANGELOG.find((entry) => entry.version === '0.3.28')?.points.join(' ')).toContain('Execution');
    const note = read('docs/v2-92-execution-ia-memoire.md');
    expect(note).toContain('V2-92');
    expect(note).toContain('435 / 223 / 23');
    expect(note).toContain('25 inchangees');
    expect(note).toContain('/api/admin/ai/proposals/execute');
    const rappelPayload = { name: 'rappel', description: 'Creer, lister ou annuler un rappel personnel borne.', options: [{ type: 3, name: 'action', description: 'Action', required: true, choices: [{ name: 'Creer', value: 'creer' }] }] };
    const autresModules = Array.from({ length: 19 }, (_, i) => ({ name: 'module-neutre-' + String(i + 1).padStart(2, '0'), description: 'Commande de module existante' }));
    const plan = planSlashSync({ moduleCommands: [rappelPayload, ...autresModules], botCommands: SLASH_JSON });
    expect(REGISTRY.all()).toHaveLength(415);
    expect(SLASH_JSON).toHaveLength(415);
    expect(plan.counts.available).toBe(435);
    expect(plan.counts.unique).toBe(223);
    expect(plan.counts.skipped).toBe(23);
    const migrations = readdirSync(join(ROOT, 'packages/database/prisma/migrations'), { withFileTypes: true }).filter((entry) => entry.isDirectory() && readFileSync(join(ROOT, 'packages/database/prisma/migrations', entry.name, 'migration.sql'), 'utf8').length > 0).length;
    expect(migrations).toBe(25);
  });
});
