import { afterEach, describe, expect, it } from 'vitest';
import { EXTENSION_RUNTIME, REGISTRY } from './commands';
import { ExtensionRegistry, ExtensionRuntime } from './extension-registry';
import { FAQ_AUTO_EXTENSION_ID, FAQ_AUTO_RULES, answerFaqAuto, type FaqAutoAnswer } from './faq-auto';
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

function restoreFaqProvider() {
  EXTENSION_RUNTIME.registerProvider(FAQ_AUTO_EXTENSION_ID, (input) => answerFaqAuto(input));
  EXTENSION_RUNTIME.setEnabled(FAQ_AUTO_EXTENSION_ID, true);
}

afterEach(() => {
  restoreFaqProvider();
});

describe('V2-47 — FAQ automatique, première extension interne réelle', () => {
  it('répond par mots-clés en ignorant casse et accents', () => {
    const ticket = answerFaqAuto('Comment ouvrir un TICKET ?');
    expect(ticket).toMatchObject({ matched: true, ruleId: 'ticket', question: 'Comment ouvrir un ticket ?' });
    expect(ticket.score).toBeGreaterThan(0);
    expect(ticket.answer).toContain('ticket');
    const reglement = answerFaqAuto('Où est le RÈGLEMENT du serveur ?');
    expect(reglement).toMatchObject({ matched: true, ruleId: 'reglement' });
    const probleme = answerFaqAuto('Bonjour, j’ai un problème avec le serveur');
    expect(probleme).toMatchObject({ matched: true, ruleId: 'ticket' });
  });

  it('renvoie une réponse de repli avec suggestions sans correspondance', () => {
    const result = answerFaqAuto('Quelle est la météo demain ?');
    expect(result.matched).toBe(false);
    expect(result.answer).toMatch(/pas trouvé/i);
    expect(result.suggestions?.length).toBeGreaterThan(0);
    expect(result.suggestions).toEqual(FAQ_AUTO_RULES.slice(0, 3).map((rule) => rule.question));
    expect(answerFaqAuto('   ').matched).toBe(false);
  });

  it('déclare faq-auto installée par défaut avec un vrai handler enregistré', async () => {
    const runtime = new ExtensionRuntime({ registry: new ExtensionRegistry() });
    const entry = runtime.snapshot().find((item) => item.id === FAQ_AUTO_EXTENSION_ID);
    expect(entry).toMatchObject({ status: 'installed_default', installed: true, hasRealHandler: true, active: true });
    expect(entry?.commands).toEqual(['faq-auto']);
    expect(runtime.ownerOf('faq-auto')).toBe('faq-auto');
    expect(runtime.hasProvider(FAQ_AUTO_EXTENSION_ID)).toBe(true);
    const result = await runtime.runExtension<FaqAutoAnswer>(FAQ_AUTO_EXTENSION_ID, 'Comment ouvrir un ticket ?');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.matched).toBe(true);
      expect(result.value.ruleId).toBe('ticket');
    }
    expect(runtime.health(FAQ_AUTO_EXTENSION_ID)).toMatchObject({ status: 'healthy', active: true, totalCalls: 1 });
  });

  it('expose la commande faq-auto dans le registre et répond via le runtime réel', async () => {
    const command = REGISTRY.get('faq-auto');
    expect(command).toBeTruthy();
    expect(command?.description).toMatch(/questions fréquentes/i);
    expect(command?.options?.[0]?.name).toBe('question');
    const out = await command!.run({ ...baseCtx, args: ['Comment', 'proposer', 'un', 'partenariat', '?'] } as any);
    expect(out.title).toBe('FAQ automatique');
    expect(out.description).toContain('partenariat');
    expect(out.footer).toContain('Comment proposer un partenariat ?');
  });

  it('retourne provider_error assaini puis isole faq-auto sans crasher les autres extensions', async () => {
    let calls = 0;
    const runtime = new ExtensionRuntime({
      registry: new ExtensionRegistry(),
      providers: {
        [FAQ_AUTO_EXTENSION_ID]: () => {
          calls += 1;
          throw new Error('panne FAQ vhp_secret123');
        },
      },
    });
    for (let i = 0; i < 3; i += 1) {
      const result = await runtime.runExtension(FAQ_AUTO_EXTENSION_ID, 'ticket');
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.status).toBe('provider_error');
        expect(result.error).toContain('vhp_••••••••');
        expect(result.error).not.toContain('secret123');
      }
    }
    expect(calls).toBe(3);
    expect(runtime.health(FAQ_AUTO_EXTENSION_ID)).toMatchObject({ status: 'provider_error', isolated: true, active: false });
    expect(runtime.isCommandActive('faq-auto')).toBe(false);
    const open = await runtime.runExtension(FAQ_AUTO_EXTENSION_ID, 'ticket');
    expect(open.ok).toBe(false);
    if (!open.ok) expect(open.status).toBe('circuit_open');
    expect(calls).toBe(3);
    const partner = await runtime.runCommand('partenariat', () => 'panneau partenariats');
    expect(partner.ok).toBe(true);
    runtime.registerProvider(FAQ_AUTO_EXTENSION_ID, (input) => answerFaqAuto(input));
    expect(runtime.setEnabled(FAQ_AUTO_EXTENSION_ID, true).ok).toBe(true);
    const recovered = await runtime.runExtension<FaqAutoAnswer>(FAQ_AUTO_EXTENSION_ID, 'signaler un abus');
    expect(recovered.ok).toBe(true);
    if (recovered.ok) expect(recovered.value.ruleId).toBe('signaler');
    expect(runtime.health(FAQ_AUTO_EXTENSION_ID)).toMatchObject({ status: 'healthy', active: true });
  });

  it('transforme une panne fournisseur en message générique côté commande', async () => {
    EXTENSION_RUNTIME.registerProvider(FAQ_AUTO_EXTENSION_ID, () => {
      throw new Error('panne commande FAQ');
    });
    EXTENSION_RUNTIME.setEnabled(FAQ_AUTO_EXTENSION_ID, true);
    const command = REGISTRY.get('faq-auto')!;
    const out = await command.run({ ...baseCtx, args: ['ticket'] } as any);
    expect(out.title).toBe('Extension momentanément indisponible');
    expect(out.description).toMatch(/erreur isolée/i);
    expect(out.description).not.toContain('panne commande FAQ');
  });

  it('masque faq-auto de l’aide et refuse sa commande quand elle est désactivée', async () => {
    const before = String(searchHelp(helpCtx, 'faq-auto').embeds[0]!.toJSON().description);
    expect(before).toContain('?faq-auto');
    expect(EXTENSION_RUNTIME.setEnabled(FAQ_AUTO_EXTENSION_ID, false).ok).toBe(true);
    expect(EXTENSION_RUNTIME.isCommandActive('faq-auto')).toBe(false);
    const hidden = String(searchHelp(helpCtx, 'faq-auto').embeds[0]!.toJSON().description);
    expect(hidden).not.toContain('?faq-auto');
    const command = REGISTRY.get('faq-auto')!;
    const out = await command.run({ ...baseCtx, args: ['ticket'] } as any);
    expect(out.title).toBe('Extension désactivée');
    expect(EXTENSION_RUNTIME.setEnabled(FAQ_AUTO_EXTENSION_ID, true).ok).toBe(true);
    expect(EXTENSION_RUNTIME.isCommandActive('faq-auto')).toBe(true);
  });
});
