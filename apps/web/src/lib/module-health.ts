export interface ModuleHealthView {
  id: string;
  cut: boolean;
  error: string | null;
  version: string | null;
}

export interface ManagerModulesView {
  modules: ModuleHealthView[];
  errors: string[];
  cutCount: number;
  heartbeat: string | null;
  raw: Record<string, unknown>;
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function optionalString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

function normalizeModule(item: unknown, index: number): ModuleHealthView | null {
  if (typeof item === 'string') return { id: item, cut: false, error: null, version: null };
  const row = record(item);
  if (!row) return null;
  const id = optionalString(row.id) ?? optionalString(row.moduleId) ?? optionalString(row.name) ?? optionalString(row.module) ?? 'module-' + (index + 1);
  const cut = row.cut === false ? false : row.cut === true || row.enabled === false || row.disabled === true;
  const error = optionalString(row.error) ?? optionalString(row.lastError) ?? (Array.isArray(row.errors) ? row.errors.map(String).join('; ') || null : null);
  return { id, cut, error, version: optionalString(row.version) };
}

/** Normalise les différentes formes de santé renvoyées par le manager (modules coupés, erreurs, heartbeat). */
export function normalizeManagerModules(raw: unknown): ManagerModulesView {
  const body = record(raw) ?? {};
  const candidates = body.modules ?? body.moduleHealth ?? body.modulesHealth ?? body.healthModules;
  const modules = Array.isArray(candidates) ? candidates.map((item, index) => normalizeModule(item, index)).filter((item): item is ModuleHealthView => item !== null) : [];
  const errors: string[] = [];
  if (Array.isArray(body.errors)) errors.push(...body.errors.map((item) => String(item)));
  const directError = optionalString(body.error);
  if (directError && !errors.includes(directError)) errors.push(directError);
  for (const mod of modules) if (mod.error && !errors.includes(mod.error)) errors.push(mod.id + ' : ' + mod.error);
  const cutFromModules = modules.filter((mod) => mod.cut).length;
  const cutCount = typeof body.cutModules === 'number' ? Math.max(cutFromModules, body.cutModules) : cutFromModules;
  return { modules, errors, cutCount, heartbeat: optionalString(body.lastHeartbeatAt), raw: body };
}
