import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const bad = new RegExp(['\\u00c3[\\u0080-\\u00bf]', '\\u00e2\\u0080[\\u0098-\\u009d]'].join('|'));
const extensions = ['.ts', '.tsx', '.md', '.json', '.mjs', '.css'];
function files(dir: string, out: string[] = []): string[] {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    if (ent.name === 'node_modules' || ent.name === '.next' || ent.name === 'dist') continue;
    const p = join(dir, ent.name);
    if (ent.isDirectory()) files(p, out);
    else if (extensions.some((ext) => ent.name.endsWith(ext)) && !ent.name.startsWith('v259-utf8.test')) out.push(p);
  }
  return out;
}
describe('V2-59 — encodage UTF-8 du panel et des réponses', () => {
  it('ne contient aucun motif de mojibake dans apps, packages, docs et README', () => {
    const roots = ['apps', 'packages', 'docs'].map((d) => join(ROOT, d));
    const list = [...roots.flatMap((r) => files(r)), join(ROOT, 'README.md')];
    const hits = list.filter((p) => bad.test(readFileSync(p, 'utf8')));
    expect(hits).toEqual([]);
  });
  it('décode APP_JS et APP_CSS embarqués avec accents corrects', () => {
    const src = readFileSync(join(ROOT, 'apps/bot/src/http.ts'), 'utf8');
    for (const name of ['APP_JS', 'APP_CSS']) {
      const m = src.match(new RegExp("const " + name + " = Buffer.from\\(\\s*'([^']+)'"));
      expect(m).toBeTruthy();
      const decoded = Buffer.from(m![1]!, 'base64').toString('utf8');
      expect(decoded.length).toBeGreaterThan(1000);
      expect(bad.test(decoded)).toBe(false);
    }
    const js = src.match(/const APP_JS = Buffer.from\(\s*'([^']+)'/);
    expect(Buffer.from(js![1]!, 'base64').toString('utf8')).toContain('Propriétaire');
  });
  it('déclare charset=utf-8 dans les en-têtes bot et le layout web', () => {
    const http = readFileSync(join(ROOT, 'apps/bot/src/http.ts'), 'utf8');
    expect(http).toContain("type = 'application/json; charset=utf-8'");
    expect(http).toContain('charset="utf-8"');
    expect(http).toContain("'text/html; charset=utf-8'");
    const layout = readFileSync(join(ROOT, 'apps/web/src/app/layout.tsx'), 'utf8');
    expect(layout).toContain('<meta charSet="utf-8" />');
    expect(layout).toContain('<html lang="fr">');
  });
});
