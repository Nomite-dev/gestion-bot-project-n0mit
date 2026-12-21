/** Fonctions pures du module tickets, testables sans Discord ni base de données. */

export interface TicketSettings {
  categoryId?: string | null;
  supportRoleId?: string | null;
  archiveCategoryId?: string | null;
  transcriptChannelId?: string | null;
  transcriptRetentionDays?: number;
  maxOpenPerUser: number;
}

export function canManageTicket(input: { hasManageChannels: boolean; supportRoleId?: string | null; actorRoleIds: readonly string[] }): boolean {
  if (input.hasManageChannels) return true;
  return Boolean(input.supportRoleId && input.actorRoleIds.includes(input.supportRoleId));
}

export function claimDecision(input: { actorId: string; claimedById?: string | null; hasManageChannels: boolean }): { ok: true } | { ok: false; reason: 'claimed_by_other' } {
  if (!input.claimedById || input.claimedById === input.actorId || input.hasManageChannels) return { ok: true };
  return { ok: false, reason: 'claimed_by_other' };
}

export function cleanTicketSubject(subject: string | null | undefined): string {
  const value = String(subject ?? '').trim().replace(/\s+/g, ' ');
  return value ? value.slice(0, 120) : 'Demande sans sujet';
}

export function ticketChannelName(userId: string, subject: string | null | undefined, nonce: number | string = Date.now()): string {
  const ascii = cleanTicketSubject(subject)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const base = (ascii || 'demande').slice(0, 70);
  const suffix = String(nonce).replace(/[^a-z0-9]/gi, '').toLowerCase().slice(-4) || '0000';
  return `ticket-${base}-${userId.slice(-4)}-${suffix}`.slice(0, 100);
}

export function canCloseTicket(input: {
  actorId: string;
  authorId: string;
  hasManageChannels: boolean;
  supportRoleId?: string | null;
  actorRoleIds: readonly string[];
}): boolean {
  if (input.actorId === input.authorId) return true;
  if (input.hasManageChannels) return true;
  return Boolean(input.supportRoleId && input.actorRoleIds.includes(input.supportRoleId));
}

export function ticketWelcomeText(input: { userId: string; subject: string; supportRoleId?: string | null }): string {
  const support = input.supportRoleId ? ` Un membre de <@&${input.supportRoleId}> va te répondre.` : '';
  return `<@${input.userId}> a ouvert un ticket : **${cleanTicketSubject(input.subject)}**.${support}\nExplique ta demande ici ; un membre du staff peut le prendre en charge avec \`/tickets prendre\` ou le fermer avec \`/tickets fermer\`.`;
}

export function ticketStatusLabel(status: string): string {
  if (status === 'open') return 'ouvert';
  if (status === 'closed') return 'fermé';
  return status;
}
