/** Tonalités d'expérience partagées : pures, sans Discord ni dépendance au core. */
export type ExperienceTone = 'info' | 'success' | 'warn' | 'error' | 'neutral';

export const EXPERIENCE_COLORS: Record<ExperienceTone, number> = {
  info: 0x2f62f0,
  success: 0x2e9e5b,
  warn: 0xe0a800,
  error: 0xd93f3f,
  neutral: 0x6b7280,
};

export const EXPERIENCE_TONE_LABELS: Record<ExperienceTone, string> = {
  info: 'Information',
  success: 'Succès',
  warn: 'Attention',
  error: 'Erreur',
  neutral: 'Neutre',
};

export function experienceColor(tone: ExperienceTone): number {
  return EXPERIENCE_COLORS[tone];
}

export function isExperienceTone(value: unknown): value is ExperienceTone {
  return value === 'info' || value === 'success' || value === 'warn' || value === 'error' || value === 'neutral';
}
