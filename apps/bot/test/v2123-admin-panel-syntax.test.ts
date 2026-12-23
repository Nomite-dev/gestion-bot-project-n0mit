import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BLACKLIST_PANEL_JS } from '../src/blacklist-panel';
import { MULTI_BAN_PANEL_JS } from '../src/multi-ban-panel';
import { GUILD_ADMIN_PANEL_JS } from '../src/guild-admin-panel';
import { AI_ASSISTANT_PANEL_JS } from '../src/ai-assistant-panel';
import { SERVER_HANDOVER_PANEL_JS } from '../src/handover-panel';
import { EXTENSION_ADMIN_PANEL_JS } from '../src/extension-admin-panel';
import { API_KEY_PANEL_JS } from '../src/api-key-panel';
import { AUDIT_FILTER_PANEL_JS } from '../src/audit-panel';

const ROOT = process.cwd();
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');

const PANELS: Array<[string, string]> = [
  ['blacklist-panel', BLACKLIST_PANEL_JS],
  ['multi-ban-panel', MULTI_BAN_PANEL_JS],
  ['guild-admin-panel', GUILD_ADMIN_PANEL_JS],
  ['ai-assistant-panel', AI_ASSISTANT_PANEL_JS],
  ['handover-panel', SERVER_HANDOVER_PANEL_JS],
  ['extension-admin-panel', EXTENSION_ADMIN_PANEL_JS],
  ['api-key-panel', API_KEY_PANEL_JS],
  ['audit-panel', AUDIT_FILTER_PANEL_JS],
];

describe('V2-123 — syntaxe du panneau admin', () => {
  it('chaque greffon panneau se parse sans erreur', () => {
    for (const [name, src] of PANELS) {
      expect(src.length, name).toBeGreaterThan(100);
      expect(() => new Function(src), name).not.toThrow();
    }
  });

  it('le bundle app.js assemble se parse sans erreur', () => {
    const http = read('apps/bot/src/http.ts');
    const m = http.match(/const APP_JS = Buffer\.from\('([A-Za-z0-9+/=]+)', 'base64'\)/);
    expect(m).toBeTruthy();
    const base = Buffer.from(m![1]!, 'base64').toString('utf8');
    const bundle = base + BLACKLIST_PANEL_JS + MULTI_BAN_PANEL_JS + GUILD_ADMIN_PANEL_JS + AI_ASSISTANT_PANEL_JS
      + SERVER_HANDOVER_PANEL_JS + EXTENSION_ADMIN_PANEL_JS + API_KEY_PANEL_JS + AUDIT_FILTER_PANEL_JS;
    expect(bundle.length).toBeGreaterThan(10000);
    expect(() => new Function(bundle)).not.toThrow();
  });

  it('les boutons d export Passation echappent leurs apostrophes', () => {
    expect(SERVER_HANDOVER_PANEL_JS).toContain("onclick=\"hoExportFormat(\\'json\\')\"");
    expect(SERVER_HANDOVER_PANEL_JS).toContain("onclick=\"hoExportFormat(\\'markdown\\')\"");
  });
});
