import type { MessageCreateOptions } from 'discord.js';
import type { EmbedSpec } from './commands';
import {
  buildAnnouncementPlanSpec,
  planAnnouncements,
  type AnnouncementItem,
  type AnnouncementPlan,
  type ChannelAccess,
} from './announcement-planner';
import { sendSpecWithV2Fallback, type ComponentsV2DispatchResult } from './components-v2-response';

/**
 * V2-131 - cablage runtime du planificateur d'annonces et rappels (V2-126).
 * Fournit la lecture de permissions d'un salon Discord, un planificateur a
 * memoire avec anti-doublon persistant sur la duree du processus et l'apercu
 * Components V2 avec repli embed. Aucun envoi n'est declenche sans appel explicite.
 */

export interface DiscordChannelAccessLike {
  id?: string | null;
  viewable?: boolean | null;
  sendable?: boolean | null;
  archived?: boolean | null;
  embedLinks?: boolean | null;
  mentionEveryone?: boolean | null;
}

/** Traduit l'etat d'un salon Discord en instantane de permissions du planificateur. */
export function channelAccessFromDiscord(channelId: string, channel: DiscordChannelAccessLike | null | undefined): ChannelAccess | null {
  if (!channel) return null;
  const id = String(channelId ?? channel.id ?? '').trim();
  if (!id) return null;
  return {
    channelId: id,
    view: channel.viewable === true,
    send: channel.sendable === true,
    embedLinks: channel.embedLinks !== false,
    mentionEveryone: channel.mentionEveryone === true,
    archived: channel.archived === true,
  };
}

export function announcementLegacyPayload(spec: EmbedSpec): MessageCreateOptions {
  const embed: Record<string, unknown> = { title: spec.title };
  if (spec.description) embed.description = spec.description;
  if (spec.fields?.length) embed.fields = spec.fields;
  if (spec.footer) embed.footer = { text: spec.footer };
  return { embeds: [embed] } as unknown as MessageCreateOptions;
}

export interface AnnouncementDispatchRuntimeOptions {
  items: () => readonly AnnouncementItem[];
  access: () => Record<string, ChannelAccess>;
  now?: () => number;
  seen?: readonly string[];
  maxPerRun?: number;
}

export interface AnnouncementDispatchRuntime {
  plan(): AnnouncementPlan;
  preview(plan?: AnnouncementPlan): { plan: AnnouncementPlan; spec: EmbedSpec; legacyPayload: MessageCreateOptions };
  commit(plan: AnnouncementPlan): number;
  seen(): string[];
  sendPreview(sender: (payload: MessageCreateOptions) => Promise<unknown>, plan?: AnnouncementPlan): Promise<ComponentsV2DispatchResult>;
}

/** Planificateur runtime : plan calculé sur l'etat courant, anti-doublon conserve apres commit. */
export function createAnnouncementDispatchRuntime(options: AnnouncementDispatchRuntimeOptions): AnnouncementDispatchRuntime {
  const history = new Set<string>(options.seen ?? []);
  const now = options.now ?? (() => Date.now());
  const compute = (): AnnouncementPlan => planAnnouncements(options.items(), {
    now: now(),
    seen: [...history],
    access: options.access(),
    ...(options.maxPerRun === undefined ? {} : { maxPerRun: options.maxPerRun }),
  });
  const preview = (plan?: AnnouncementPlan) => {
    const decided = plan ?? compute();
    const spec = buildAnnouncementPlanSpec(decided);
    return { plan: decided, spec, legacyPayload: announcementLegacyPayload(spec) };
  };
  return {
    plan: compute,
    preview,
    commit(plan) {
      let added = 0;
      for (const entry of plan.due) {
        if (!history.has(entry.dedupKey)) { history.add(entry.dedupKey); added += 1; }
      }
      return added;
    },
    seen: () => [...history],
    sendPreview(sender, plan) {
      const built = preview(plan);
      return sendSpecWithV2Fallback(sender, built.spec, built.legacyPayload, { category: 'animations' });
    },
  };
}
