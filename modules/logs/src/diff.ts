/** Fonctions pures du module logs : comparaisons et mise en forme, sans dépendance Discord. */

export interface SetDiff {
  added: string[];
  removed: string[];
}

/** Ce qui est apparu et ce qui a disparu entre deux listes, trié pour des journaux stables. */
export function diffSets(before: Iterable<string>, after: Iterable<string>): SetDiff {
  const a = new Set(before);
  const b = new Set(after);
  return {
    added: [...b].filter((x) => !a.has(x)).sort(),
    removed: [...a].filter((x) => !b.has(x)).sort(),
  };
}

export function isEmptyDiff(d: SetDiff): boolean {
  return d.added.length === 0 && d.removed.length === 0;
}

/** Coupe un texte pour qu'il tienne dans un champ d'embed, sans casser un emoji ni le laisser vide. */
export function clip(text: string | null | undefined, max = 300): string {
  const t = (text ?? '').trim();
  if (!t) return '(vide)';
  if (max <= 0) return '';
  const chars = Array.from(t);
  if (chars.length <= max) return t;
  if (max === 1) return '…';
  return chars.slice(0, max - 1).join('') + '…';
}

/** Transforme un changement de valeur en « avant → après » (valeur absente = « aucun »). */
export function change(before: unknown, after: unknown): string {
  const f = (v: unknown) => (v === null || v === undefined || v === '' ? 'aucun' : String(v));
  return `${f(before)} → ${f(after)}`;
}

export interface FieldChange {
  label: string;
  before: unknown;
  after: unknown;
  render?: (value: unknown) => unknown;
}

/** Ne garde que les champs réellement modifiés et les rend en lignes « Libellé : avant → après ». */
export function diffFields(fields: readonly FieldChange[]): string[] {
  return fields
    .filter((f) => !Object.is(f.before, f.after))
    .map((f) => {
      const b = f.render ? f.render(f.before) : f.before;
      const a = f.render ? f.render(f.after) : f.after;
      return `${f.label} : ${change(b, a)}`;
    });
}

export type VoiceMove =
  | { kind: 'join'; to: string }
  | { kind: 'leave'; from: string }
  | { kind: 'move'; from: string; to: string };

/** Décrit un changement d'état vocal, ou null si le salon n'a pas changé (muet, caméra...). */
export function voiceMove(before: string | null, after: string | null): VoiceMove | null {
  const b = before?.trim() || null;
  const a = after?.trim() || null;
  if (b === a) return null;
  if (!b && a) return { kind: 'join', to: a };
  if (b && !a) return { kind: 'leave', from: b };
  return { kind: 'move', from: b as string, to: a as string };
}
