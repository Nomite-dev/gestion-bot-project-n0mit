import type { ActionRowBuilder } from 'discord.js';
import { customIdsOf } from './panel-kit';

export type InteractionKind = 'button' | 'string' | 'channel' | 'role' | 'user' | 'modal';

export interface InteractionRoute {
  kind: InteractionKind;
  pattern: string;
  handler: string;
  note?: string;
}

/**
 * Cartographie unique des custom_id émis par le bot et de leur handler.
 * Toute nouvelle interaction doit être ajoutée ici et couverte par le test de cohérence.
 */
export const INTERACTION_ROUTES: readonly InteractionRoute[] = [
  { kind: 'button', pattern: 'setup:step:*', handler: 'setup:wizard-step' },
  { kind: 'button', pattern: 'setup:refresh', handler: 'setup:wizard-refresh' },
  { kind: 'button', pattern: 'setup:open:config', handler: 'setup:open-config' },
  { kind: 'button', pattern: 'giveaway:join:*', handler: 'giveaways:join' },
  { kind: 'button', pattern: 'giveaway:reroll:*', handler: 'giveaways:reroll' },
  { kind: 'button', pattern: 'poll:vote:*', handler: 'sondages:vote' },
  { kind: 'button', pattern: 'aide:home', handler: 'help-router:home' },
  { kind: 'button', pattern: 'aide:search', handler: 'help-router:search' },
  { kind: 'button', pattern: 'aide:close', handler: 'help-router:close' },
  { kind: 'button', pattern: 'aide:nav:*', handler: 'help-router:nav' },
  { kind: 'string', pattern: 'aide:cat', handler: 'help-router:category' },
  { kind: 'string', pattern: 'aide:sub', handler: 'help-router:subcategory' },
  { kind: 'modal', pattern: 'aide:search_modal', handler: 'help-router:search-modal' },
  { kind: 'button', pattern: 'cfg:btn:*', handler: 'config:button' },
  { kind: 'button', pattern: 'cfg:toggle:automod', handler: 'config:automod-toggle' },
  { kind: 'button', pattern: 'cfg:ar:toggle', handler: 'config:antiraid-toggle' },
  { kind: 'button', pattern: 'cfg:ar:threshold', handler: 'config:antiraid-threshold' },
  { kind: 'button', pattern: 'cfg:am:invites', handler: 'config:automod-invites' },
  { kind: 'button', pattern: 'cfg:am:links', handler: 'config:automod-links' },
  { kind: 'button', pattern: 'cfg:am:mentions', handler: 'config:automod-mentions' },
  { kind: 'button', pattern: 'cfg:am:words', handler: 'config:automod-words' },
  { kind: 'button', pattern: 'cfg:lg:*', handler: 'config:log-flags' },
  { kind: 'button', pattern: 'cfg:nv:*', handler: 'config:levels' },
  { kind: 'button', pattern: 'cfg:mod:*', handler: 'config:modules' },
  { kind: 'button', pattern: 'cfg:pv:*', handler: 'config:preview' },
  { kind: 'string', pattern: 'cfg:rubric', handler: 'config:rubric' },
  { kind: 'channel', pattern: 'cfg:ch:welcome', handler: 'config:welcome-channel' },
  { kind: 'channel', pattern: 'cfg:ch:log', handler: 'config:log-channel' },
  { kind: 'channel', pattern: 'cfg:ch:ticketcat', handler: 'config:ticket-category' },
  { kind: 'role', pattern: 'cfg:am:exempt', handler: 'config:automod-exempt' },
  { kind: 'role', pattern: 'cfg:role:auto', handler: 'config:autorole' },
  { kind: 'modal', pattern: 'cfg:ar:threshold_modal', handler: 'config:antiraid-threshold-modal' },
  { kind: 'modal', pattern: 'cfg:nv:min_modal', handler: 'config:levels-min-modal' },
  { kind: 'modal', pattern: 'cfg:nv:max_modal', handler: 'config:levels-max-modal' },
  { kind: 'modal', pattern: 'cfg:am:mentions_modal', handler: 'config:automod-mentions-modal' },
  { kind: 'modal', pattern: 'cfg:am:words_modal', handler: 'config:automod-words-modal' },
  { kind: 'modal', pattern: 'cfg:modal:prefix', handler: 'config:prefix-modal' },
  { kind: 'modal', pattern: 'cfg:modal:welcome', handler: 'config:welcome-modal' },
  { kind: 'button', pattern: 'ticket:open', handler: 'tickets:open' },
  { kind: 'button', pattern: 'ticket:claim', handler: 'tickets:claim' },
  { kind: 'button', pattern: 'ticket:close', handler: 'tickets:close' },
  { kind: 'user', pattern: 'ticket:add', handler: 'tickets:add-member' },
  { kind: 'user', pattern: 'ticket:remove', handler: 'tickets:remove-member' },
  { kind: 'modal', pattern: 'ticket:modal', handler: 'tickets:open-modal' },
  { kind: 'string', pattern: 'rr:pick', handler: 'roles:pick' },
  { kind: 'user', pattern: 'mod:target', handler: 'moderation:target' },
  { kind: 'button', pattern: 'mod:act:*', handler: 'moderation:action' },
  { kind: 'button', pattern: 'partenariat:*', handler: 'partners:button' },
  { kind: 'channel', pattern: 'partenariat:salon:annonces', handler: 'partners:channel' },
  { kind: 'channel', pattern: 'partenariat:salon:staff', handler: 'partners:channel' },
  { kind: 'string', pattern: 'partenariat:mention', handler: 'partners:mention' },
  { kind: 'modal', pattern: 'partenariat:code', handler: 'partners:lookup-modal' },
  { kind: 'modal', pattern: 'partenariat:fiche', handler: 'partners:edit-modal' },
  { kind: 'button', pattern: 'admin:refresh:*', handler: 'admin:refresh' },
];

function matches(pattern: string, id: string): boolean {
  if (pattern.endsWith('*')) return id.startsWith(pattern.slice(0, -1));
  return pattern === id;
}

export function resolveInteractionRoute(kind: InteractionKind, customId: string): InteractionRoute | null {
  const value = String(customId ?? '');
  if (!value || value.length > 100) return null;
  const routes = INTERACTION_ROUTES.filter((route) => route.kind === kind && matches(route.pattern, value));
  if (!routes.length) return null;
  // Une route exacte gagne toujours sur un préfixe générique (ex. partenariat:mention).
  return routes.find((route) => !route.pattern.endsWith('*')) ?? routes[0]!;
}

export function interactionKindOfType(type: unknown): InteractionKind | null {
  if (type === 2) return 'button';
  if (type === 3) return 'string';
  if (type === 5) return 'user';
  if (type === 6) return 'role';
  if (type === 8) return 'channel';
  return null;
}

export function auditInteractionPayload(rows: Array<ActionRowBuilder<any>> = [], modalIds: string[] = []): CoherenceReport {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  const unhandled: CoherenceReport['unhandled'] = [];
  for (const row of rows) {
    const json = row.toJSON() as { components?: Array<{ custom_id?: string; type?: number }> };
    for (const component of json.components ?? []) {
      const id = component.custom_id;
      if (!id) continue;
      if (seen.has(id)) duplicates.add(id);
      seen.add(id);
      const kind = interactionKindOfType(component.type);
      if (!kind || !resolveInteractionRoute(kind, id)) unhandled.push({ kind: kind ?? 'button', customId: id });
    }
  }
  for (const id of modalIds) {
    if (seen.has(id)) duplicates.add(id);
    seen.add(id);
    if (!resolveInteractionRoute('modal', id)) unhandled.push({ kind: 'modal', customId: id });
  }
  return { duplicates: [...duplicates], unhandled };
}

export interface CoherenceReport {
  duplicates: string[];
  unhandled: Array<{ kind: InteractionKind; customId: string }>;
}

export function auditInteractionRows(kind: InteractionKind, rows: Array<ActionRowBuilder<any>>, modalIds: string[] = []): CoherenceReport {
  const ids = [...customIdsOf(rows), ...modalIds];
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  const unhandled: CoherenceReport['unhandled'] = [];
  for (const id of ids) {
    if (seen.has(id)) duplicates.add(id);
    seen.add(id);
    const effectiveKind: InteractionKind = modalIds.includes(id) ? 'modal' : kind;
    if (!resolveInteractionRoute(effectiveKind, id)) unhandled.push({ kind: effectiveKind, customId: id });
  }
  return { duplicates: [...duplicates], unhandled };
}
