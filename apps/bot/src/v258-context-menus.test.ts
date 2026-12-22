import { describe, expect, it } from 'vitest';
import { CONTEXT_MENUS, CONTEXT_MENU_JSON, buildMessageContextMenuReply, buildUserContextMenuReply, contextMenuDefinition } from './context-menus';

describe('socle menus contextuels V2-58', () => {
  it('declare quatre menus membre et quatre menus message valides', () => {
    expect(CONTEXT_MENUS.filter((menu) => menu.type === 2)).toHaveLength(4);
    expect(CONTEXT_MENUS.filter((menu) => menu.type === 3)).toHaveLength(4);
    expect(new Set(CONTEXT_MENUS.map((menu) => menu.name)).size).toBe(CONTEXT_MENUS.length);
    for (const menu of CONTEXT_MENUS) {
      expect(menu.name.length).toBeLessThanOrEqual(32);
      expect(menu.description.length).toBeGreaterThan(5);
      expect([2, 3]).toContain(menu.type);
    }
    expect(CONTEXT_MENU_JSON).toEqual(CONTEXT_MENUS.map((menu) => ({ name: menu.name, type: menu.type })));
    expect(contextMenuDefinition('Fiche membre', 2)?.type).toBe(2);
    expect(contextMenuDefinition('Fiche membre', 3)).toBeUndefined();
  });

  it('construit une fiche membre triee avec roles filtres', () => {
    const result = buildUserContextMenuReply('Fiche membre', {
      id: '42',
      displayName: 'Ada',
      joinedAt: '2026-01-02T00:00:00Z',
      user: { id: '42', username: 'ada', bot: false, createdAt: '2025-12-01T00:00:00Z' },
      roles: { cache: [{ name: '@everyone', position: 0 }, { name: 'Membre', position: 1 }, { name: 'Admin', position: 5 }] },
    });
    expect(result).not.toBeNull();
    expect(result?.ephemeral).toBe(true);
    expect(result?.spec.title).toBe('Fiche membre');
    const fields = result?.spec.fields ?? [];
    expect(fields.find((field) => field.name === 'Identifiant')?.value).toBe('42');
    expect(fields.find((field) => field.name === 'A rejoint')?.value).toBe('2026-01-02');
    expect(fields.find((field) => field.name === 'Roles')?.value).toBe('Admin, Membre');
  });

  it('liste les roles ou signale leur absence', () => {
    const result = buildUserContextMenuReply('Roles du membre', { id: '7', roles: { cache: [] } });
    expect(result?.spec.title).toBe('Roles du membre');
    expect(result?.spec.fields?.find((field) => field.name === 'Nombre')?.value).toBe('0');
    expect(result?.spec.fields?.find((field) => field.name === 'Liste')?.value).toBe('Aucun role');
  });

  it('decrit un message et produit une citation tronquee', () => {
    const message = {
      id: 'm1',
      content: 'Bonjour\nMonde',
      createdAt: '2026-12-21T10:00:00Z',
      channelId: 'chan',
      url: 'https://discord.com/channels/1/chan/m1',
      author: { id: '42', username: 'ada', tag: 'ada#0001' },
    };
    const info = buildMessageContextMenuReply('Infos message', message);
    expect(info?.spec.title).toBe('Infos message');
    expect(info?.spec.fields?.find((field) => field.name === 'Salon')?.value).toBe('<#chan>');
    expect(info?.spec.fields?.find((field) => field.name === 'Lien')?.value).toBe(message.url);
    const quote = buildMessageContextMenuReply('Citer le message', message);
    expect(quote?.ephemeral).toBe(true);
    expect(quote?.spec.description).toBe('> Bonjour\n> Monde');
  });

  it('retourne null pour un menu inconnu', () => {
    expect(buildUserContextMenuReply('Inexistant', { id: '1' })).toBeNull();
    expect(buildMessageContextMenuReply('Inexistant', { id: 'm' , content: '' })).toBeNull();
  });
});
