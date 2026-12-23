import type { MessageCreateOptions } from 'discord.js';
import type { EmbedSpec } from './commands';
import {
  BUILTIN_STAFF_MACROS,
  buildStaffMacroSpec,
  findStaffMacro,
  renderStaffMacro,
  validateStaffMacro,
  type RenderedStaffMacro,
  type StaffMacro,
} from './staff-macros';
import { sendSpecWithV2Fallback, type ComponentsV2DispatchResult } from './components-v2-response';

/**
 * V2-130 - cablage runtime des macros staff (V2-125).
 * Registre par serveur amorce avec les macros d'exemple, validation avant
 * enregistrement, rendu contextuel et apercu Components V2 avec repli embed.
 */

export interface StaffMacroAddInput {
  id: string;
  name: string;
  category: StaffMacro['category'];
  body: string;
  description?: string;
}

export interface StaffMacroAddResult {
  ok: boolean;
  errors: string[];
}

export interface StaffMacroRegistry {
  list(guildId: string): StaffMacro[];
  add(guildId: string, input: StaffMacroAddInput): StaffMacroAddResult;
  remove(guildId: string, macroId: string): boolean;
}

/** Registre en memoire par serveur : chaque serveur demarre avec ses propres copies des macros d'exemple. */
export function createStaffMacroRegistry(initial: readonly StaffMacro[] = BUILTIN_STAFF_MACROS): StaffMacroRegistry {
  const guilds = new Map<string, StaffMacro[]>();
  const seed = (): StaffMacro[] => initial.map((macro) => ({ ...macro }));
  const bucket = (guildId: string): StaffMacro[] => {
    const key = String(guildId ?? '').trim() || 'global';
    let list = guilds.get(key);
    if (!list) { list = seed(); guilds.set(key, list); }
    return list;
  };
  return {
    list: (guildId) => bucket(guildId).map((macro) => ({ ...macro })),
    add(guildId, input) {
      const list = bucket(guildId);
      const macro: StaffMacro = {
        id: String(input.id ?? '').trim(),
        name: String(input.name ?? '').trim(),
        category: input.category,
        body: String(input.body ?? ''),
        ...(input.description ? { description: String(input.description).trim() } : {}),
        builtin: false,
      };
      const validation = validateStaffMacro(macro, { existingIds: list.map((entry) => entry.id) });
      if (!validation.ok) return { ok: false, errors: validation.errors };
      list.push(macro);
      return { ok: true, errors: [] };
    },
    remove(guildId, macroId) {
      const list = bucket(guildId);
      const index = list.findIndex((entry) => entry.id === String(macroId ?? '').trim() && !entry.builtin);
      if (index < 0) return false;
      list.splice(index, 1);
      return true;
    },
  };
}

export interface StaffMacroReplyPreview {
  macro: StaffMacro;
  rendered: RenderedStaffMacro;
  spec: EmbedSpec;
  legacyPayload: MessageCreateOptions;
}

export type StaffMacroReplyResult =
  | { ok: true; preview: StaffMacroReplyPreview }
  | { ok: false; reason: 'macro_introuvable' | 'contexte_vide' };

/** Embed de repli historique construit depuis l'EmbedSpec de la macro. */
export function staffMacroLegacyPayload(spec: EmbedSpec): MessageCreateOptions {
  const embed: Record<string, unknown> = { title: spec.title };
  if (spec.description) embed.description = spec.description;
  if (spec.fields?.length) embed.fields = spec.fields;
  if (spec.footer) embed.footer = { text: spec.footer };
  return { embeds: [embed] } as unknown as MessageCreateOptions;
}

/** Prepare la reponse macro : recherche par identifiant ou libelle, rendu echappe, apercu V2 borne. */
export function prepareStaffMacroReply(
  registry: StaffMacroRegistry,
  guildId: string,
  query: string,
  context: Record<string, unknown> = {},
): StaffMacroReplyResult {
  const needle = String(query ?? '').trim();
  if (needle.length === 0) return { ok: false, reason: 'contexte_vide' };
  const macro = findStaffMacro(registry.list(guildId), needle);
  if (!macro) return { ok: false, reason: 'macro_introuvable' };
  const rendered = renderStaffMacro(macro, context);
  const spec = buildStaffMacroSpec(rendered, macro);
  return { ok: true, preview: { macro, rendered, spec, legacyPayload: staffMacroLegacyPayload(spec) } };
}

/** Envoie la reponse macro en Components V2, avec repli embed si Discord refuse le payload. */
export async function sendStaffMacroReply(
  sender: (payload: MessageCreateOptions) => Promise<unknown>,
  registry: StaffMacroRegistry,
  guildId: string,
  query: string,
  context: Record<string, unknown> = {},
): Promise<{ result: StaffMacroReplyResult; dispatch?: ComponentsV2DispatchResult }> {
  const result = prepareStaffMacroReply(registry, guildId, query, context);
  if (!result.ok) return { result };
  const dispatch = await sendSpecWithV2Fallback(sender, result.preview.spec, result.preview.legacyPayload, { category: 'tickets' });
  return { result, dispatch };
}
