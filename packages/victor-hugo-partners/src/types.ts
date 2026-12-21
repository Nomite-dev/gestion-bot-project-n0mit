/** Types de l'API Partenariats inter-serveurs. */
export const PARTNER_EVENT_TYPES = ['request', 'accepted', 'refused', 'cancelled', 'ended'] as const;
export type PartnerEventType = (typeof PARTNER_EVENT_TYPES)[number];

export interface PartnerProfile {
  code?: string | null;
  guild_id?: string;
  name?: string;
  /** Effectif Discord (nom historique côté bot). */
  members?: number;
  /** Même effectif, nom snake_case du contrat API. */
  member_count?: number;
  online?: number;
  icon?: string | null;
  invite?: string | null;
  pub?: string | null;
  open?: boolean;
  min_members?: number;
  new_code?: boolean;
}

export interface PartnerServerInput {
  name: string;
  /** Effectif Discord (alias historique). */
  members?: number;
  /** Effectif Discord, nom snake_case du contrat API. */
  member_count?: number;
  online?: number;
  icon?: string | null;
  invite?: string | null;
  pub?: string | null;
  open?: boolean;
  min_members?: number;
  code?: string | null;
  new_code?: boolean;
}

export interface PartnerLink {
  id: number;
  status?: string;
  direction?: string | null;
  created_ts?: number | null;
  answered_ts?: number | null;
  ended_ts?: number | null;
  ended_by?: string | null;
  requested_by?: string | null;
  answered_by?: string | null;
  guild_id?: string;
  code?: string | null;
  peer?: PartnerProfile | null;
}

export interface PartnerEvent {
  id: number;
  type: PartnerEventType | (string & {});
  guild_id: string;
  link?: PartnerLink | null;
  me?: PartnerProfile | null;
  by?: string | null;
  ts?: number | null;
}

export interface PartnerEnvelope {
  ok: boolean;
  error?: string;
}

export interface PartnerServerResponse extends PartnerEnvelope {
  code?: string;
  server?: PartnerProfile;
  new_code?: boolean;
}

export interface PartnerLookupResponse extends PartnerEnvelope {
  server?: PartnerProfile;
}

export interface PartnerRequestResponse extends PartnerEnvelope {
  link?: PartnerLink;
  request?: PartnerLink;
}

export interface PartnerLinksResponse extends PartnerEnvelope {
  links?: PartnerLink[];
  link?: PartnerLink;
}

export interface PartnerEventsResponse extends PartnerEnvelope {
  last_id?: number;
  events?: PartnerEvent[];
}

export interface PartnerMeResponse extends PartnerEnvelope {
  partner?: { name?: string; id?: string; code?: string };
  name?: string;
  id?: string;
}
