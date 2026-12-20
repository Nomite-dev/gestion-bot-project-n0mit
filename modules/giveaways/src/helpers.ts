export interface GiveawaySettings {
  channelId?: string | null;
  messageId?: string | null;
  prize?: string | null;
  endsAt?: string | null;
  winnersCount: number;
  active: boolean;
  status?: string | null;
}

export function normalizePrize(raw: string | null | undefined): { ok: true; value: string } | { ok: false; message: string } {
  const value = String(raw ?? '').trim().replace(/\s+/g, ' ');
  if (value.length < 3) return { ok: false, message: 'Le lot doit contenir au moins 3 caractères.' };
  if (value.length > 120) return { ok: false, message: 'Le lot ne peut pas dépasser 120 caractères.' };
  return { ok: true, value };
}

export function parseDurationMinutes(raw: string | null | undefined): number | null {
  const value = String(raw ?? '').trim().toLowerCase();
  const match = /^(\d{1,3})\s*([mhdj])$/.exec(value);
  if (!match) return null;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const unit = match[2];
  const factor = unit === 'm' ? 1 : unit === 'h' ? 60 : 1440;
  const minutes = amount * factor;
  return minutes > 43200 ? null : minutes;
}

export function giveawayEndsAt(nowMs: number, minutes: number): string {
  return new Date(nowMs + Math.max(1, minutes) * 60_000).toISOString();
}

export function chooseWinners(entrantIds: readonly string[], count: number, random: () => number = Math.random): string[] {
  const pool = [...new Set(entrantIds.filter((id) => typeof id === 'string' && id.length > 0))];
  const winners: string[] = [];
  const target = Math.max(0, Math.min(Math.floor(count), pool.length));
  while (winners.length < target) {
    const index = Math.min(pool.length - 1, Math.floor(Math.max(0, Math.min(0.999999, random())) * pool.length));
    const picked = pool.splice(index, 1)[0];
    if (picked) winners.push(picked);
  }
  return winners;
}

export function timeLeftLabel(endsAt: string | null | undefined, nowMs: number): string {
  const end = Date.parse(String(endsAt ?? ''));
  if (!Number.isFinite(end) || end <= nowMs) return 'terminé';
  const totalMinutes = Math.ceil((end - nowMs) / 60_000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return days + 'j ' + hours + 'h';
  if (hours > 0) return hours + 'h ' + minutes + 'min';
  return minutes + 'min';
}
