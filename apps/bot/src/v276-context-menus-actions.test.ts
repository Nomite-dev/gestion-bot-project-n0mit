import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PermissionFlagsBits } from 'discord.js';
import { CHANGELOG, VERSION } from './changelog';
import { SLASH_JSON } from './commands';
import { planSlashSync } from './slash-sync';
import { CONTEXT_MENUS, CONTEXT_MENU_JSON, contextMenuDefinition } from './context-menus';
import {
  CONTEXT_MENU_DELETE_WARN_REASON,
  CONTEXT_MENU_WARN_REASON,
  evaluateContextMenuAccess,
  executeContextMenuAction,
  type ContextActorLike,
  type ContextMenuActionStore,
  type ContextSanctionRow,
  type ContextTargetMemberLike,
} from './context-menu-actions';
import { handleContextMenuInteraction } from './context-menu-runtime';

const ROOT = process.cwd();
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');
const rappelPayload = {
  name: 'rappel',
  description: 'Créer, lister ou annuler un rappel personnel borné.',
  options: [
    { type: 3, name: 'action', description: 'Action', required: true, choices: [{ name: 'Créer', value: 'creer' }] },
    { type: 3, name: 'duree', description: 'Durée' },
    { type: 3, name: 'texte', description: 'Texte' },
    { type: 3, name: 'identifiant', description: 'Identifiant' },
  ],
};
const autresModules = Array.from({ length: 19 }, (_, i) => ({ name: 'module-neutre-' + String(i + 1).padStart(2, '0'), description: 'Commande de module existante' }));
const modPerms = { has: (bit: bigint) => bit === PermissionFlagsBits.ModerateMembers };
const modAndMessagePerms = { has: (bit: bigint) => bit === PermissionFlagsBits.ModerateMembers || bit === PermissionFlagsBits.ManageMessages };
const actor = (over: Partial<ContextActorLike> = {}): ContextActorLike => ({ id: 'mod1', permissions: modPerms, highestRolePosition: 5, ...over });
const target = (over: Partial<ContextTargetMemberLike> = {}): ContextTargetMemberLike => ({ id: 'u1', highestRolePosition: 2, ...over });

function makeStore(overrides: Partial<ContextMenuActionStore> = {}): ContextMenuActionStore {
  return {
    readDossier: vi.fn(async () => [] as ContextSanctionRow[]),
    countWarnings: vi.fn(async () => 1),
    createWarn: vi.fn(async () => ({ caseNumber: 12 })),
    deleteMessage: vi.fn(async () => true),
    recordReport: vi.fn(async () => true),
    ...overrides,
  };
}

describe('V2-76 — menus contextuels et actions de moderation', () => {
  it('publie 0.3.12, documente les 8 menus et laisse les compteurs slash a 435 / 223 / 23', () => {
    expect(VERSION).toBe(CHANGELOG[0]?.version);
    expect(CHANGELOG.some((entry) => entry.version === '0.3.12')).toBe(true);
    expect(read('apps/bot/src/changelog.ts')).toContain("version: '0.3.12'");
    const note = read('docs/v2-76-menus-contextuels.md');
    expect(note).toContain('V2-76');
    expect(note).toContain('435 / 223 / 23');
    expect(note).toContain('25 migrations');
    const doc = read('docs/context-menus.md');
    expect(doc).toContain('4 membre, 4 message');
    expect(doc).toContain('435 disponibles, 223 uniques et 23 ignorees');
    const bots = read('apps/bot/src/bots.ts');
    expect(bots).toContain('handleContextMenuInteraction(i, { botId: bot.id');
    expect(bots).not.toContain('buildUserContextMenuReply(i.commandName');
    const index = read('apps/bot/src/index.ts');
    expect(index).toContain("handleContextMenuInteraction(i, { botId: 'discord'");
    const plan = planSlashSync({ moduleCommands: [rappelPayload, ...autresModules], botCommands: SLASH_JSON });
    expect(plan.counts.available).toBe(435);
    expect(plan.counts.unique).toBe(223);
    expect(plan.counts.skipped).toBe(23);
    expect(CONTEXT_MENUS).toHaveLength(8);
    expect(CONTEXT_MENUS.filter((menu) => menu.type === 2)).toHaveLength(4);
    expect(CONTEXT_MENUS.filter((menu) => menu.type === 3)).toHaveLength(4);
    expect(CONTEXT_MENUS.map((menu) => menu.name)).toEqual(expect.arrayContaining(['Dossier membre', 'Avertir', 'Signaler le message', 'Supprimer et avertir']));
    expect(contextMenuDefinition('Dossier membre', 2)?.action).toBe('dossier');
    expect(contextMenuDefinition('Avertir', 2)?.action).toBe('avertir');
    expect(contextMenuDefinition('Signaler le message', 3)?.action).toBe('signaler');
    expect(contextMenuDefinition('Supprimer et avertir', 3)?.action).toBe('supprimer-avertir');
    expect(CONTEXT_MENU_JSON).toHaveLength(8);
    expect(CONTEXT_MENU_JSON.every((menu) => Object.keys(menu).sort().join(',') === 'name,type')).toBe(true);
  });

  it('controle permissions, cible, proprietaire et hierarchie avant action', () => {
    expect(evaluateContextMenuAccess({ action: 'dossier', actor: actor(), targetMember: target({ highestRolePosition: 99 }) }).allowed).toBe(true);
    expect(evaluateContextMenuAccess({ action: 'avertir', actor: actor({ permissions: { has: () => false } }), targetMember: target() })).toMatchObject({ allowed: false, code: 'missing-permission' });
    expect(evaluateContextMenuAccess({ action: 'avertir', actor: actor(), targetMember: target() }).allowed).toBe(true);
    expect(evaluateContextMenuAccess({ action: 'avertir', actor: actor({ highestRolePosition: 2 }), targetMember: target({ highestRolePosition: 2 }) })).toMatchObject({ allowed: false, code: 'target-not-below-actor' });
    expect(evaluateContextMenuAccess({ action: 'avertir', actor: actor(), targetMember: target({ isGuildOwner: true }) })).toMatchObject({ allowed: false, code: 'target-owner' });
    expect(evaluateContextMenuAccess({ action: 'avertir', actor: actor(), targetMember: target({ id: 'mod1' }) })).toMatchObject({ allowed: false, code: 'self-target' });
    expect(evaluateContextMenuAccess({ action: 'avertir', actor: actor(), targetMember: target({ isBot: true }) })).toMatchObject({ allowed: false, code: 'target-bot' });
    expect(evaluateContextMenuAccess({ action: 'avertir', actor: actor({ isGuildOwner: true, permissions: null }), targetMember: target() }).allowed).toBe(true);
    expect(evaluateContextMenuAccess({ action: 'supprimer-avertir', actor: actor({ permissions: modPerms }), targetMember: target(), message: { id: 'm1' } })).toMatchObject({ allowed: false, code: 'missing-permission' });
    expect(evaluateContextMenuAccess({ action: 'supprimer-avertir', actor: actor({ permissions: modAndMessagePerms }), targetMember: target(), message: { id: 'm1' } }).allowed).toBe(true);
    expect(evaluateContextMenuAccess({ action: 'signaler', actor: { id: 'member1', permissions: null, highestRolePosition: 0 }, message: { id: 'm1' } }).allowed).toBe(true);
    expect(evaluateContextMenuAccess({ action: 'signaler', actor: { id: 'member1', permissions: null, highestRolePosition: 0 }, message: null })).toMatchObject({ allowed: false, code: 'target-missing' });
  });

  it('lit le dossier borne via le port injecte', async () => {
    const store = makeStore({
      readDossier: vi.fn(async () => [
        { type: 'warn', reason: 'Bruit', status: 'APPLIED', caseNumber: 4, createdAt: '2026-12-20T00:00:00Z' },
        { type: 'ban', reason: null, status: 'REVOKED', caseNumber: 0, createdAt: null },
      ]),
    });
    const result = await executeContextMenuAction({ action: 'dossier', botId: 'b1', guildId: 'g1', actor: actor(), targetMember: target(), store });
    expect(result.status).toBe('ok');
    expect(result.spec.title).toBe('Dossier membre');
    expect(result.spec.description).toContain('warn : 1');
    expect(result.spec.description).toContain('#4');
    expect(result.spec.fields?.find((field) => field.name === 'Membre')?.value).toBe('<@u1>');
    expect(store.readDossier).toHaveBeenCalledWith({ botId: 'b1', guildId: 'g1', userId: 'u1', take: 15 });
  });

  it('refuse avertir sans hierarchie et enregistre sinon un avertissement trace', async () => {
    const deniedStore = makeStore();
    const denied = await executeContextMenuAction({ action: 'avertir', botId: 'b1', guildId: 'g1', actor: actor(), targetMember: target({ highestRolePosition: 7 }), store: deniedStore });
    expect(denied.status).toBe('denied');
    expect(deniedStore.createWarn).not.toHaveBeenCalled();
    const store = makeStore({ countWarnings: vi.fn(async () => 3) });
    const result = await executeContextMenuAction({ action: 'avertir', botId: 'b1', guildId: 'g1', actor: actor(), targetMember: target(), store });
    expect(result.status).toBe('ok');
    expect(result.spec.title).toBe('Avertissement enregistre');
    expect(store.createWarn).toHaveBeenCalledWith({ botId: 'b1', guildId: 'g1', userId: 'u1', moderatorId: 'mod1', reason: CONTEXT_MENU_WARN_REASON });
    expect(result.spec.fields?.find((field) => field.name === 'Total')?.value).toBe('3 avertissement(s)');
  });

  it('supprime puis avertit, et n avertit pas si la suppression echoue', async () => {
    const failedStore = makeStore({ deleteMessage: vi.fn(async () => false) });
    const failed = await executeContextMenuAction({ action: 'supprimer-avertir', botId: 'b1', guildId: 'g1', actor: actor({ permissions: modAndMessagePerms }), targetMember: target(), message: { id: 'm1' }, store: failedStore });
    expect(failed.status).toBe('failed');
    expect(failed.code).toBe('delete-failed');
    expect(failedStore.createWarn).not.toHaveBeenCalled();
    const store = makeStore({ countWarnings: vi.fn(async () => 2) });
    const result = await executeContextMenuAction({ action: 'supprimer-avertir', botId: 'b1', guildId: 'g1', actor: actor({ permissions: modAndMessagePerms }), targetMember: target(), message: { id: 'm1' }, store });
    expect(result.status).toBe('ok');
    expect(store.deleteMessage).toHaveBeenCalledTimes(1);
    expect(store.createWarn).toHaveBeenCalledWith({ botId: 'b1', guildId: 'g1', userId: 'u1', moderatorId: 'mod1', reason: CONTEXT_MENU_DELETE_WARN_REASON });
    expect(result.spec.title).toBe('Message supprime et auteur averti');
  });

  it('signale un message au journal et echoue proprement si le stockage refuse', async () => {
    const store = makeStore();
    const ok = await executeContextMenuAction({ action: 'signaler', botId: 'b1', guildId: 'g1', actor: { id: 'member1', permissions: null, highestRolePosition: 0 }, message: { id: 'm1', authorId: 'u1', channelId: 'c1', url: 'https://discord.com/channels/g1/c1/m1' }, store });
    expect(ok.status).toBe('ok');
    expect(ok.spec.title).toBe('Signalement transmis');
    expect(store.recordReport).toHaveBeenCalledWith(expect.objectContaining({ actorId: 'member1', messageId: 'm1', messageAuthorId: 'u1' }));
    const bad = await executeContextMenuAction({ action: 'signaler', botId: 'b1', guildId: 'g1', actor: { id: 'member1', permissions: null, highestRolePosition: 0 }, message: { id: 'm1' }, store: makeStore({ recordReport: vi.fn(async () => false) }) });
    expect(bad.status).toBe('failed');
  });

  it('route une interaction membre factice vers le port et repond en ephemere', async () => {
    const store = makeStore({ readDossier: vi.fn(async () => [{ type: 'warn', reason: 'Rappel', caseNumber: 9, status: 'APPLIED', createdAt: '2026-12-21T10:00:00Z' }]) });
    const reply = vi.fn(async (payload: unknown) => payload);
    const interaction: any = {
      guild: { id: 'g1', ownerId: 'owner1', members: { fetch: vi.fn(async () => null) } },
      user: { id: 'mod1', bot: false },
      member: { id: 'mod1', permissions: modPerms, roles: { highest: { position: 5 } }, user: { id: 'mod1', bot: false } },
      memberPermissions: modPerms,
      isUserContextMenuCommand: () => true,
      isMessageContextMenuCommand: () => false,
      commandName: 'Dossier membre',
      targetMember: { id: 'u1', roles: { highest: { position: 2 } }, user: { id: 'u1', bot: false } },
      reply,
    };
    const handled = await handleContextMenuInteraction(interaction, { botId: 'b1', guildOwnerId: 'owner1', store });
    expect(handled).toBe(true);
    expect(reply).toHaveBeenCalledTimes(1);
    const payload = reply.mock.calls[0]?.[0] as any;
    expect(payload.ephemeral).toBe(true);
    expect(JSON.stringify(payload.embeds)).toContain('Dossier membre');
    expect(JSON.stringify(payload.embeds)).toContain('Rappel');
    expect(store.readDossier).toHaveBeenCalledTimes(1);
  });

  it('conserve le menu de lecture existant via le meme routeur', async () => {
    const reply = vi.fn(async (payload: unknown) => payload);
    const interaction: any = {
      guild: { id: 'g1', ownerId: 'owner1', members: { fetch: vi.fn(async () => null) } },
      user: { id: 'u1', bot: false },
      member: { id: 'u1', permissions: null, roles: { highest: { position: 1 } }, user: { id: 'u1', bot: false } },
      isUserContextMenuCommand: () => true,
      isMessageContextMenuCommand: () => false,
      commandName: 'Fiche membre',
      targetMember: { id: 'u2', displayName: 'Ada', user: { id: 'u2', username: 'ada', bot: false }, roles: { cache: [] } },
      reply,
    };
    const handled = await handleContextMenuInteraction(interaction, { botId: 'b1', guildOwnerId: 'owner1' });
    expect(handled).toBe(true);
    const payload = reply.mock.calls[0]?.[0] as any;
    expect(payload.ephemeral).toBe(true);
    expect(JSON.stringify(payload.embeds)).toContain('Fiche membre');
  });
});
