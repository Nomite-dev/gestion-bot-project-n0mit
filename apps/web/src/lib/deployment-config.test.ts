import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const root = new URL('../../../../', import.meta.url);
const yaml = readFileSync(new URL('render.yaml', root), 'utf8');
const pkg = JSON.parse(readFileSync(new URL('apps/web/package.json', root), 'utf8')) as { scripts?: Record<string, string> };

describe('V2-52 — configuration de déploiement du panel web', () => {
  it('déclare un service Render nomite-web sans secret et avec un health check dédié', () => {
    expect(yaml).toContain('name: nomite-web');
    expect(yaml).toContain('runtime: node');
    expect(yaml).toContain('buildCommand: npm install && npm run build --workspace @nomite/web');
    expect(yaml).toContain('startCommand: npm run start --workspace @nomite/web');
    expect(yaml).toContain('healthCheckPath: /api/health');
    expect(yaml).toMatch(/key: MANAGER_API_KEY\s+sync: false/);
    expect(yaml).toMatch(/key: MANAGER_ADMIN_KEYS_JSON\s+sync: false/);
    expect(yaml).not.toMatch(/MANAGER_API_KEY:\s*\S+/);
  });

  it('expose les scripts de build et de démarrage attendus', () => {
    expect(pkg.scripts?.build).toBe('next build');
    expect(pkg.scripts?.start).toBe('next start -p ${PORT:-3000}');
  });
});
