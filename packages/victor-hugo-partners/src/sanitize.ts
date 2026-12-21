import { neutralizeMassMentions } from './mentions';
import type { PartnerEvent, PartnerLink, PartnerProfile } from './types';

/** Lit un effectif positif sans confondre absence et zéro. */
export function readPartnerMemberCount(raw: unknown): number | undefined {
  if (raw === null || raw === undefined || raw === '') return undefined;
  const value = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(value) || value < 0) return undefined;
  return Math.floor(value);
}

/** Copie sûre d'une fiche : la pub ne peut jamais déclencher @everyone/@here. */
export function sanitizePartnerProfile(profile: PartnerProfile | null | undefined): PartnerProfile | null {
  if (!profile) return null;
  const members = readPartnerMemberCount(profile.members) ?? readPartnerMemberCount(profile.member_count);
  return {
    ...profile,
    pub: typeof profile.pub === 'string' ? neutralizeMassMentions(profile.pub) : profile.pub,
    ...(members !== undefined ? { members, member_count: members } : {}),
  };
}

export function sanitizePartnerLink(link: PartnerLink | null | undefined): PartnerLink | null {
  if (!link) return null;
  return { ...link, peer: sanitizePartnerProfile(link.peer) };
}

/** Neutralise obligatoirement link.peer.pub (et me.pub par défense en profondeur). */
export function sanitizePartnerEvent(event: PartnerEvent): PartnerEvent {
  return {
    ...event,
    link: sanitizePartnerLink(event.link),
    me: sanitizePartnerProfile(event.me),
  };
}
