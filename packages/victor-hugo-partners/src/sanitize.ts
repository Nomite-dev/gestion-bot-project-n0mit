import { neutralizeMassMentions } from './mentions';
import type { PartnerEvent, PartnerLink, PartnerProfile } from './types';

/** Copie sûre d'une fiche : la pub ne peut jamais déclencher @everyone/@here. */
export function sanitizePartnerProfile(profile: PartnerProfile | null | undefined): PartnerProfile | null {
  if (!profile) return null;
  return {
    ...profile,
    pub: typeof profile.pub === 'string' ? neutralizeMassMentions(profile.pub) : profile.pub,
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
