/** Fonctions pures du module logs : comparaisons et mise en forme, sans dépendance Discord. */

export interface SetDiff {
  added: string[];
  removed: string[];
}

/** Ce qui est apparu et ce qui a disparu entre deux listes (rôles, permissions...). */
export function diffSets(before: Iterable<string>, after: Iterable<string>): SetDiff {
  const a = new Set(before);
  const b = new Set(after);
  return {
    added: [...b].filter((x) => !a.has(x)),
    removed: [...a].filter((x) => !b.has(x)),
  };
}

export function isEmptyDiff(d: SetDiff): boolean {
  return d.added.length === 0 && d.removed.length === 0;
}

/** Coupe un texte pour qu'il tienne dans un champ d'embed, sans le laisser vide. */
export function clip(text: string | null | undefined, max = 300): string {
  const t = (text ?? '').trim();
  if (!t) return '(vide)';
  return t.length > max ? t.slice(0, max - 1) + '…' : t;
}

/** Transforme un changement de valeur en « avant → après » (valeur absente = « aucun »). */
export function change(before: unknown, after: unknown): string {
  const f = (v: unknown) => (v === null || v === undefined || v === '' ? 'aucun' : String(v));
  return `${f(before)} → ${f(after)}`;
}

export type VoiceMove =
  | { kind: 'join'; to: string }
  | { kind: 'leave'; from: string }
  | { kind: 'move'; from: string; to: string };

/** Décrit un changement d'état vocal, ou null si le salon n'a pas changé (muet, caméra...). */
export function voiceMove(before: string | null, after: string | null): VoiceMove | null {
  if (before === after) return null;
  if (!before && after) return { kind: 'join', to: after };
  if (before && !after) return { kind: 'leave', from: before };
  return { kind: 'move', from: before as string, to: after as string };
}
