import { afterEach, describe, expect, it } from 'vitest';
import { EXTENSION_RUNTIME, REGISTRY } from './commands';
import { ExtensionRegistry, ExtensionRuntime, canInstallExtension, type ExtensionRegistryEntry } from './extension-registry';
import { VEILLE_STATUTS_EXTENSION_ID, answerVeilleStatuts, type VeilleStatutsAnswer } from './veille-statuts';
import { searchHelp, type HelpContext } from './help';

const helpCtx: HelpContext = {
  prefix: '?',
  plan: 'free',
  licence: 'NT-••••',
  member: null,
  enabledCategories: new Set(['Outils']),
};

const baseCtx = {
  botId: 'bot-test',
  channelId: 'chan-test',
  guild: null,
  member: null,
  prefix: '?',
  licence: 'NT-••••',
  plan: 'free',
  botName: 'Nomite',
  guildCount: 1,
  uptimeSec: 10,
  pingMs: 1,
};

function restoreVeilleProvider() {
  EXTENSION_RUNTIME.registerProvider(VEILLE_STATUTS_EXTENSION_ID, (input) => answerVeilleStatuts(input));
  if (EXTENSION_RUNTIME.isInstalled(VEILLE_STATUTS_EXTENSION_ID)) {
    EXTENSION_RUNTIME.setEnabled(VEILLE_STATUTS_EXTENSION_ID, true);
    EXTENSION_RUNTIME.uninstall(VEILLE_STATUTS_EXTENSION_ID);
  }
}

afterEach(() => {
  restoreVeilleProvider();
});

describe('V2-48 — veille-statuts, extension interne soumise au quota', () => {
  it('résume les états de services en ignorant casse et accents', () => {
    const degraded = answerVeilleStatuts('BOT=OK, Render = Dégradé; db:ok');
    expect(degraded.overall).toBe('degraded');
    expect(degraded.label).toBe('Dégradé');
    expect(degraded.checks).toHaveLength(3);
    expect(degraded.issues).toEqual(['Hébergement Render : Dégradé (Dégradé)']);
    expect(degraded.watched).toContain('render');
    const ok = answerVeilleStatuts('bot=ok render=up db:sain');
    expect(ok.overall).toBe('ok');
    expect(ok.summary).toMatch(/opérationnels/i);
    const down = answerVeilleStatuts('bot=ok db=ko');
    expect(down.overall).toBe('down');
    expect(down.issues.join(' ')).toContain('Base de données');
  });

  it('gère une entrée vide ou non reconnue sans lever d’erreur', () => {
    const empty = answerVeilleStatuts('   ');
    expect(empty.overall).toBe('unknown');
    expect(empty.summary).toMatch(/bot=ok/i);
    expect(empty.checks).toEqual([]);
    const unknown = answerVeilleStatuts('service-inconnu=peut-etre');
    expect(unknown.overall).toBe('unknown');
    expect(unknown.label).toBe('Inconnu');
    expect(unknown.checks[0]).toMatchObject({ service: 'service-inconnu', level: 'unknown' });
  });

  it('déclare veille-statuts disponible, installable et comptabilisée dans le quota Free', () => {
    const registry = new ExtensionRegistry();
    const entry = registry.get(VEILLE_STATUTS_EXTENSION_ID);
    expect(entry).toMatchObject({
      status: 'available',
      installed: false,
      installable: true,
      hasRealHandler: true,
      free: true,
      quotaExempt: false,
    });
    expect(entry?.commands).toEqual(['veille-statuts']);
    const runtime = new ExtensionRuntime({ registry });
    expect(runtime.hasProvider(VEILLE_STATUTS_EXTENSION_ID)).toBe(true);
    expect(runtime.quota('free')).toMatchObject({ used: 0, remaining: 1, enforced: true });
    expect(runtime.install('free', VEILLE_STATUTS_EXTENSION_ID)).toMatchObject({ ok: true });
    expect(runtime.isInstalled(VEILLE_STATUTS_EXTENSION_ID)).toBe(true);
    expect(runtime.health(VEILLE_STATUTS_EXTENSION_ID)).toMatchObject({ status: 'healthy', active: true });
    expect(runtime.quota('free')).toMatchObject({ premium: false, used: 1, limit: 1, remaining: 0, enforced: true });
    expect(runtime.quota('monthly')).toMatchObject({ premium: true, used: 1, limit: null, remaining: null, enforced: false });
    const entries = registry.list();
    const extra: ExtensionRegistryEntry = {
      id: 'extra-quota', name: 'Extra', description: '', status: 'available', source: 'catalog', installed: false,
      installable: true, hasRealHandler: true, free: true, quotaExempt: false, commands: [],
    };
    expect(canInstallExtension('free', [...entries, extra], 'extra-quota')).toMatchObject({ allowed: false, code: 'quota' });
    expect(canInstallExtension('lifetime', [...entries, extra], 'extra-quota').allowed).toBe(true);
  });

  it('exécute le vrai handler via le runtime et expose la commande', async () => {
    const runtime = new ExtensionRuntime({ registry: new ExtensionRegistry() });
    expect(runtime.install('free', VEILLE_STATUTS_EXTENSION_ID).ok).toBe(true);
    const result = await runtime.runExtension<VeilleStatutsAnswer>(VEILLE_STATUTS_EXTENSION_ID, 'bot=ok render=ok db=degraded');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.overall).toBe('degraded');
      expect(result.value.checks).toHaveLength(3);
    }
    expect(runtime.health(VEILLE_STATUTS_EXTENSION_ID)).toMatchObject({ status: 'healthy', totalCalls: 1 });
    const command = REGISTRY.get('veille-statuts');
    expect(command?.description).toMatch(/services/i);
    expect(command?.options?.[0]?.name).toBe('etat');
    const out = await command!.run({ ...baseCtx, args: ['bot=ok', 'render=degraded'] } as any);
    expect(out.title).toBe('Veille des statuts · Dégradé');
    expect(out.description).toContain('dégradé');
    expect(out.fields?.[0]?.value).toContain('Hébergement Render');
    expect(out.footer).toBe('2 service(s) contrôlé(s)');
    expect(EXTENSION_RUNTIME.isInstalled(VEILLE_STATUTS_EXTENSION_ID)).toBe(true);
    expect(EXTENSION_RUNTIME.quota('free')).toMatchObject({ used: 1, remaining: 0 });
  });

  it('retourne provider_error assaini puis isole veille-statuts en circuit_open', async () => {
    let calls = 0;
    const runtime = new ExtensionRuntime({
      registry: new ExtensionRegistry(),
      providers: {
        [VEILLE_STATUTS_EXTENSION_ID]: () => {
          calls += 1;
          throw new Error('panne veille vhp_secret123');
        },
      },
    });
    expect(runtime.install('free', VEILLE_STATUTS_EXTENSION_ID).ok).toBe(true);
    for (let i = 0; i < 3; i += 1) {
      const result = await runtime.runExtension(VEILLE_STATUTS_EXTENSION_ID, 'bot=ok');
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.status).toBe('provider_error');
        expect(result.error).toContain('vhp_••••••••');
        expect(result.error).not.toContain('secret123');
      }
    }
    expect(calls).toBe(3);
    expect(runtime.health(VEILLE_STATUTS_EXTENSION_ID)).toMatchObject({ status: 'provider_error', isolated: true, active: false });
    expect(runtime.isCommandActive('veille-statuts')).toBe(false);
    const open = await runtime.runExtension(VEILLE_STATUTS_EXTENSION_ID, 'bot=ok');
    expect(open.ok).toBe(false);
    if (!open.ok) expect(open.status).toBe('circuit_open');
    expect(calls).toBe(3);
    runtime.registerProvider(VEILLE_STATUTS_EXTENSION_ID, (input) => answerVeilleStatuts(input));
    expect(runtime.setEnabled(VEILLE_STATUTS_EXTENSION_ID, true).ok).toBe(true);
    const recovered = await runtime.runExtension<VeilleStatutsAnswer>(VEILLE_STATUTS_EXTENSION_ID, 'bot=ok');
    expect(recovered.ok).toBe(true);
    if (recovered.ok) expect(recovered.value.overall).toBe('ok');
    expect(runtime.health(VEILLE_STATUTS_EXTENSION_ID)).toMatchObject({ status: 'healthy', active: true });
  });

  it('transforme une panne fournisseur en message générique côté commande', async () => {
    EXTENSION_RUNTIME.registerProvider(VEILLE_STATUTS_EXTENSION_ID, () => {
      throw new Error('panne commande veille');
    });
    const command = REGISTRY.get('veille-statuts')!;
    const out = await command.run({ ...baseCtx, args: ['bot=ok'] } as any);
    expect(out.title).toBe('Extension momentanément indisponible');
    expect(out.description).toMatch(/erreur isolée/i);
    expect(out.description).not.toContain('panne commande veille');
  });

  it('masque veille-statuts de l’aide et refuse sa commande quand elle est désactivée', async () => {
    const command = REGISTRY.get('veille-statuts')!;
    await command.run({ ...baseCtx, args: ['bot=ok'] } as any);
    const before = String(searchHelp(helpCtx, 'veille-statuts').embeds[0]!.toJSON().description);
    expect(before).toContain('?veille-statuts');
    expect(EXTENSION_RUNTIME.setEnabled(VEILLE_STATUTS_EXTENSION_ID, false).ok).toBe(true);
    expect(EXTENSION_RUNTIME.isCommandActive('veille-statuts')).toBe(false);
    const hidden = String(searchHelp(helpCtx, 'veille-statuts').embeds[0]!.toJSON().description);
    expect(hidden).not.toContain('?veille-statuts');
    const out = await command.run({ ...baseCtx, args: ['bot=ok'] } as any);
    expect(out.title).toBe('Extension désactivée');
  });
});
