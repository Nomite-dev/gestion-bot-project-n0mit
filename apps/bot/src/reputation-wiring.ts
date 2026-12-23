import type { MessageCreateOptions } from 'discord.js';
import type { EmbedSpec } from './commands';
import {
  applyReputationEvent,
  buildReputationSpec,
  redeemReputationReward,
  splitReputationGrants,
  type RedeemOutcome,
  type ReputationEventKind,
  type ReputationGrant,
  type ReputationOutcome,
  type ReputationProfile,
  type ReputationReward,
  type ReputationRule,
  type ReputationState,
} from './member-reputation';
import { sendSpecWithV2Fallback, type ComponentsV2DispatchResult } from './components-v2-response';

/**
 * V2-131 - cablage runtime de la reputation membre opt-in et de la boutique (V2-127).
 * Registre par serveur et par membre : opt-in explicite, gains avec cooldown,
 * rachat de recompenses, suivi des gratifications et apercu Components V2 masque
 * avec repli embed. Aucun identifiant complet n'est expose dans l'apercu.
 */

export interface ReputationMember {
  profile: ReputationProfile;
  state: ReputationState;
}

export interface ReputationRegistry {
  member(guildId: string, userId: string): ReputationMember;
  setOptIn(guildId: string, userId: string, optIn: boolean, now: number): ReputationMember;
  recordEvent(guildId: string, userId: string, kind: ReputationEventKind, now: number, rules?: readonly ReputationRule[]): ReputationOutcome;
  redeem(guildId: string, userId: string, reward: ReputationReward, now: number, cooldownSec?: number): RedeemOutcome;
  split(guildId: string, userId: string, now: number): { active: ReputationGrant[]; expired: ReputationGrant[]; rolesToRemove: string[] };
  preview(guildId: string, userId: string, now: number, title?: string): { spec: EmbedSpec; legacyPayload: MessageCreateOptions };
  count(): number;
}

/** Registre en memoire : un etat par couple serveur/membre, opt-in desactive par defaut. */
export function createReputationRegistry(): ReputationRegistry {
  const members = new Map<string, ReputationMember>();
  const key = (guildId: string, userId: string) => String(guildId ?? '').trim() + ':' + String(userId ?? '').trim();
  const member = (guildId: string, userId: string): ReputationMember => {
    let entry = members.get(key(guildId, userId));
    if (!entry) {
      entry = {
        profile: { userId: String(userId ?? ''), optIn: false, points: 0 },
        state: { points: 0, grants: [], cooldowns: {} },
      };
      members.set(key(guildId, userId), entry);
    }
    return entry;
  };
  return {
    member,
    setOptIn(guildId, userId, optIn, now) {
      const entry = member(guildId, userId);
      entry.profile.optIn = optIn === true;
      entry.profile.updatedAt = now;
      return entry;
    },
    recordEvent(guildId, userId, kind, now, rules) {
      const entry = member(guildId, userId);
      const outcome = applyReputationEvent(entry.profile, kind, { now, ...(rules ? { rules } : {}) });
      if (outcome.applied) {
        entry.profile.points = outcome.pointsAfter;
        entry.profile.lastEventAt = now;
        entry.profile.updatedAt = now;
        entry.state.points = outcome.pointsAfter;
      }
      return outcome;
    },
    redeem(guildId, userId, reward, now, cooldownSec) {
      const entry = member(guildId, userId);
      const outcome = redeemReputationReward(entry.state, reward, { now, ...(cooldownSec === undefined ? {} : { cooldownSec }) });
      if (outcome.ok) {
        entry.state.points = outcome.pointsAfter;
        entry.profile.points = outcome.pointsAfter;
        if (outcome.grant) entry.state.grants = [...entry.state.grants, outcome.grant];
        entry.state.cooldowns = { ...(entry.state.cooldowns ?? {}), [reward.id]: now };
        entry.profile.updatedAt = now;
      }
      return outcome;
    },
    split(guildId, userId, now) {
      return splitReputationGrants(member(guildId, userId).state.grants, now);
    },
    count: () => members.size,
    preview(guildId, userId, now, title) {
      const entry = member(guildId, userId);
      const spec = buildReputationSpec(entry.profile, entry.state, { now, ...(title ? { title } : {}) });
      const embed: Record<string, unknown> = { title: spec.title };
      if (spec.description) embed.description = spec.description;
      if (spec.fields?.length) embed.fields = spec.fields;
      if (spec.footer) embed.footer = { text: spec.footer };
      return { spec, legacyPayload: { embeds: [embed] } as unknown as MessageCreateOptions };
    },
  };
}

/** Envoie l'apercu de reputation en Components V2, avec repli embed sur refus Discord. */
export function sendReputationPreview(
  sender: (payload: MessageCreateOptions) => Promise<unknown>,
  preview: { spec: EmbedSpec; legacyPayload: MessageCreateOptions },
): Promise<ComponentsV2DispatchResult> {
  return sendSpecWithV2Fallback(sender, preview.spec, preview.legacyPayload, { category: 'economie' });
}
