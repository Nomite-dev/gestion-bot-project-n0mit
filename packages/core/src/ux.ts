import { translate } from './i18n';

export type UxTone = 'info' | 'success' | 'warn' | 'error' | 'neutral';

export const UX_COLORS: Record<UxTone, number> = {
  info: 0x2f62f0,
  success: 0x2e9e5b,
  warn: 0xe0a800,
  error: 0xd93f3f,
  neutral: 0x6b7280,
};

export const UX_EMOJI: Record<UxTone, string> = {
  info: 'ℹ️',
  success: '✅',
  warn: '⚠️',
  error: '⛔',
  neutral: '•',
};

export function uxColor(tone: UxTone): number {
  return UX_COLORS[tone];
}

export function uxTitle(tone: UxTone, text: string): string {
  return UX_EMOJI[tone] + ' ' + text;
}

function normalize(text: string): string {
  return String(text ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/** Déduit la tonalité d'un message ou d'un titre sans modifier le texte affiché. */
export function inferTone(text: string): UxTone {
  const value = normalize(text);
  if (/(erreur|invalide|impossible|interdit|refus|echec|failed|error|introuvable|manquant|absent|panne|bloque|banni|expulse)/.test(value)) return 'error';
  if (/(attention|avertissement|risque|limite|depasse|aucun|aucune|vide|desactive|non configure|non defini|warn|quarantaine)/.test(value)) return 'warn';
  if (/(succes|reussi|termine|envoye|enregistre|configure|\bactive\b|\bok\b|bravo|gagne|valide|success|done|pret)/.test(value)) return 'success';
  return 'info';
}

export interface SetupStep {
  id: string;
  label: string;
  done: boolean;
  hint?: string;
}

export interface SetupGuideField {
  name: string;
  value: string;
  inline: boolean;
}

export interface SetupGuide {
  title: string;
  tone: UxTone;
  color: number;
  done: number;
  total: number;
  percent: number;
  checklist: string;
  nextStep: string | null;
  fields: SetupGuideField[];
  footer: string;
}

/** Construit un parcours de configuration guidé, localisé et testable sans Discord. */
export function buildSetupGuide(steps: SetupStep[], locale: string | null | undefined = 'fr'): SetupGuide {
  const total = steps.length;
  const done = steps.filter((s) => s.done).length;
  const percent = total ? Math.round((done / total) * 100) : 100;
  const next = steps.find((s) => !s.done) ?? null;
  const tone: UxTone = next ? (percent >= 50 ? 'warn' : 'error') : 'success';
  const title = translate(locale, next ? 'setup.title.incomplete' : 'setup.title.complete');
  const checklist = steps.map((s) => (s.done ? '✅' : '⬜') + ' ' + s.label).join('\n');
  const nextText = next ? next.label + (next.hint ? ' — ' + next.hint : '') : translate(locale, 'setup.no_next');
  const fields: SetupGuideField[] = [
    { name: translate(locale, 'setup.progress_field'), value: translate(locale, 'setup.progress', { done, total, percent }), inline: true },
    { name: translate(locale, 'setup.next_step'), value: nextText.slice(0, 1024), inline: false },
  ];
  return {
    title,
    tone,
    color: uxColor(tone),
    done,
    total,
    percent,
    checklist,
    nextStep: next ? next.id : null,
    fields,
    footer: translate(locale, next ? 'setup.footer.incomplete' : 'setup.footer.complete'),
  };
}
