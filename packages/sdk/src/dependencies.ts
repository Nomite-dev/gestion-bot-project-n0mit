import type { ModuleManifest } from './module';
import { ModuleContractError } from './module';

export interface ResolveResult {
  order: ModuleManifest[];
  rejected: { id: string; reason: string }[];
}

export interface DependencyValidation {
  ok: boolean;
  order: string[];
  issues: { id: string; reason: string }[];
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

/** Diagnostic complet du graphe de dépendances, sans lever d'exception. */
export function validateDependencies(manifests: ModuleManifest[]): DependencyValidation {
  const result = resolveLoadOrder(manifests);
  return { ok: result.rejected.length === 0, order: result.order.map((m) => m.id), issues: result.rejected };
}

/** Variante stricte pour l'outillage et les tests : lève une erreur si le graphe est invalide. */
export function assertValidDependencies(manifests: ModuleManifest[]): ModuleManifest[] {
  const result = resolveLoadOrder(manifests);
  if (result.rejected.length) {
    throw new ModuleContractError(
      result.rejected[0]!.id,
      'dépendances',
      result.rejected.map((r) => `${r.id} : ${r.reason}`),
    );
  }
  return result.order;
}
