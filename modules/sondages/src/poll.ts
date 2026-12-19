export const MAX_OPTIONS = 10;
export const EMOJIS = ['1️⃣','2️⃣','3️⃣','4️⃣','5️⃣','6️⃣','7️⃣','8️⃣','9️⃣','🔟'];

export function parseOptions(raw: string): string[] {
  return raw
    .split(/[|\n;]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, MAX_OPTIONS);
}

export function parseDuration(hours: number | null, now = Date.now()): number {
  const h = hours && hours > 0 ? Math.min(hours, 168) : 24;
  return now + h * 3_600_000;
}

export function tally(counts: number[]): { counts: number[]; total: number } {
  const clean = counts.map((n) => (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0));
  return { counts: clean, total: clean.reduce((a, b) => a + b, 0) };
}

export function percentages(counts: number[]): number[] {
  const { counts: c, total } = tally(counts);
  return c.map((n) => (total === 0 ? 0 : Math.round((n / total) * 100)));
}

export function remaining(endsAt: number, now = Date.now()): string {
  const ms = endsAt - now;
  if (ms <= 0) return 'terminé';
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
}
