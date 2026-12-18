import type { ModuleManifest } from './module';

export interface ResolveResult {
  order: ModuleManifest[];
  rejected: { id: string; reason: string }[];
}

/**
 * Trie les modules pour que chaque dépendance soit chargée avant son dépendant.
 * Un module aux dépendances manquantes ou circulaires est écarté, les autres continuent.
 */
export function resolveLoadOrder(manifests: ModuleManifest[]): ResolveResult {
  const byId = new Map<string, ModuleManifest>();
  const rejected: { id: string; reason: string }[] = [];

  for (const m of manifests) {
    if (byId.has(m.id)) rejected.push({ id: m.id, reason: 'identifiant en double' });
    else byId.set(m.id, m);
  }

  const state = new Map<string, 'visiting' | 'ok' | 'bad'>();
  const reasons = new Map<string, string>();
  const order: ModuleManifest[] = [];

  const visit = (id: string): boolean => {
    const s = state.get(id);
    if (s === 'ok') return true;
    if (s === 'bad') return false;
    if (s === 'visiting') {
      reasons.set(id, 'dépendance circulaire');
      state.set(id, 'bad');
      return false;
    }
    const m = byId.get(id)!;
    state.set(id, 'visiting');
    for (const dep of m.dependsOn) {
      if (!byId.has(dep)) {
        reasons.set(id, `dépendance manquante : ${dep}`);
        state.set(id, 'bad');
        return false;
      }
      if (!visit(dep)) {
        if (!reasons.has(id)) reasons.set(id, `dépendance en échec : ${dep}`);
        state.set(id, 'bad');
        return false;
      }
    }
    state.set(id, 'ok');
    order.push(m);
    return true;
  };

  for (const id of byId.keys()) visit(id);
  for (const [id, reason] of reasons) rejected.push({ id, reason });
  return { order, rejected };
}
