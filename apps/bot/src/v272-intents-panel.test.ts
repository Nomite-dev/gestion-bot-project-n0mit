import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CHANGELOG, VERSION } from './changelog';
import { summarizePrivilegedIntents } from './intent-notices';
import { buildServerHealthSummary } from './server-summary';

const ROOT = process.cwd();
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');

describe('V2-72 — intents privilegies visibles au journal et au panneau', () => {
  it('expose la synthese des intents dans le payload /health et son type', () => {
    const index = read('apps/bot/src/index.ts');
    expect(index).toContain("import { summarizePrivilegedIntents } from './intent-notices';");
    expect(index).toContain('intents: summarizePrivilegedIntents(managed),');
    expect(read('apps/bot/src/http.ts')).toContain('intents?: unknown;');
  });

  it('garde les avertissements de journal et journalise les echecs de notification sans les masquer', () => {
    const bots = read('apps/bot/src/bots.ts');
    expect(bots).toContain("intentJournalWarning('MessageContent')");
    expect(bots).toContain("intentJournalWarning('ServerMembers')");
    expect(bots).toContain('Alerte intents aux proprietaires non envoyee');
    expect(bots).toContain('Aucun proprietaire joint pour l alerte intents');
    expect(bots).toContain('Lecture des intents deja notifies impossible');
    expect(bots).toContain('Enregistrement des intents notifies impossible');
    expect(bots).not.toContain('await this.warnIntents(bot).catch(() => {});');
    const ctxCall = bots.slice(bots.indexOf('private context('), bots.indexOf('private context(') + 1200);
    expect(ctxCall).toContain('intents: summarizePrivilegedIntents(');
    expect(ctxCall).toContain('prefixEnabled: bot.prefixEnabled');
  });

  it('alimente le panneau via le resume /health sans passer le service en erreur', () => {
    const summary = buildServerHealthSummary({
      ok: true, status: 'ok', guilds: 1, pingMs: 15, modules: [{ id: 'logs', version: '1.3.0', cut: false }],
      intents: summarizePrivilegedIntents([{ id: 'b1', name: 'Bot A', ready: true, prefixEnabled: false, membersEnabled: false }]),
    });
    expect(summary.ok).toBe(true);
    expect(summary.status).toBe('ok');
    expect(summary.statusLabel).toBe('Operationnel avec avertissements');
    expect(summary.intentsMissing).toEqual(['MessageContent', 'ServerMembers']);
    expect(summary.alerts.some((alert) => alert.includes('Message Content') && alert.includes('Server Members'))).toBe(true);
  });

  it('documente les deux intents, leurs consequences et le fait que les erreurs ne sont pas masquees', () => {
    const doc = read('docs/discord-intents-justification.md');
    expect(doc).toContain('Server Members Intent');
    expect(doc).toContain('Message Content Intent');
    expect(doc).toContain('sans masquer');
    expect(doc).toContain('intents privilegies manquants');
    expect(doc).toContain('Alerte intents aux proprietaires non envoyee');
  });

  it('conserve la version 0.3.8 documentee dans le changelog', () => {
    expect(CHANGELOG.some((note) => note.version === '0.3.8')).toBe(true);
    expect(VERSION).toBe(CHANGELOG[0]?.version);
    expect(read('apps/bot/src/changelog.ts')).toContain("version: '0.3.8'");
    expect(read('docs/v2-72-intents-panel.md')).toContain('V2-72');
  });
});
