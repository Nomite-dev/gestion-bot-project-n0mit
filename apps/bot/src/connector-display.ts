export interface ConnectorDisplayEntry {
  name: string;
  value: string;
}

function clean(value: unknown): string {
  return String(value ?? '').trim().toLowerCase();
}

/** Un connecteur de test (cle « test », valeur « test ») ne doit jamais apparaître au staff. */
export function isTestConnector(name: unknown, value: unknown): boolean {
  return clean(name) === 'test' && clean(value) === 'test';
}

export function visibleConnectors(items: unknown): ConnectorDisplayEntry[] {
  if (!items || typeof items !== 'object' || Array.isArray(items)) return [];
  return Object.entries(items as Record<string, unknown>)
    .map(([name, value]) => ({ name, value: String(value ?? '') }))
    .filter((entry) => !isTestConnector(entry.name, entry.value));
}

export function formatConnectors(items: unknown, empty = 'Aucun connecteur.'): string {
  const visible = visibleConnectors(items);
  if (!visible.length) return empty;
  return visible.map((entry) => '- **' + entry.name + '** : ' + entry.value).join('\n');
}
