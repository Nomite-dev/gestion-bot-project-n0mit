export interface LevelRow {
  userId: string;
  xp: number;
}

export interface LevelProgress {
  level: number;
  xp: number;
  currentLevelXp: number;
  nextLevelXp: number;
  xpIntoLevel: number;
  xpNeeded: number;
  percent: number;
}

/** Palier cumulatif : niveau 1 = 0 XP, niveau 2 = 100 XP, niveau 3 = 300 XP, etc. */
export function xpForLevel(level: number): number {
  const clean = Math.max(1, Math.floor(Number.isFinite(level) ? level : 1));
  return 50 * clean * (clean - 1);
}

export function levelFromXp(xp: number): number {
  const clean = Math.max(0, Math.floor(Number.isFinite(xp) ? xp : 0));
  let level = 1;
  while (level < 1000 && clean >= xpForLevel(level + 1)) level += 1;
  return level;
}

export function levelProgress(xp: number): LevelProgress {
  const clean = Math.max(0, Math.floor(Number.isFinite(xp) ? xp : 0));
  const level = levelFromXp(clean);
  const currentLevelXp = xpForLevel(level);
  const nextLevelXp = xpForLevel(level + 1);
  const span = Math.max(1, nextLevelXp - currentLevelXp);
  const xpIntoLevel = clean - currentLevelXp;
  return {
    level,
    xp: clean,
    currentLevelXp,
    nextLevelXp,
    xpIntoLevel,
    xpNeeded: Math.max(0, nextLevelXp - clean),
    percent: Math.max(0, Math.min(100, Math.round((xpIntoLevel / span) * 100))),
  };
}

export function rankLevels(rows: readonly LevelRow[]): Array<LevelRow & { rank: number; level: number }> {
  return [...rows]
    .sort((a, b) => b.xp - a.xp || a.userId.localeCompare(b.userId))
    .map((row, index) => ({ ...row, xp: Math.max(0, Math.floor(row.xp || 0)), rank: index + 1, level: levelFromXp(row.xp) }));
}

export function formatLevelProgress(userId: string, xp: number): string {
  const p = levelProgress(xp);
  return '<@' + userId + '> — niveau ' + p.level + ' · ' + p.xp + ' XP · ' + p.xpIntoLevel + '/' + (p.nextLevelXp - p.currentLevelXp) + ' XP vers le niveau ' + (p.level + 1) + ' (' + p.percent + ' %)';
}
