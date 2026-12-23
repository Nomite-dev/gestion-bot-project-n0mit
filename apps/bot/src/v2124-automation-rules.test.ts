import { describe, expect, it } from 'vitest';
import { MessageFlags } from 'discord.js';
import {
  RULE_PREVIEW_MAX,
  RULE_SKIP_LABELS,
  buildRuleDryRunSpec,
  defuseRuleMentions,
  evaluateCondition,
  evaluateRule,
  maskRulePreview,
  planConditionalRules,
  ruleActionLabel,
  type ConditionalRule,
  type RuleFacts,
} from './automation-rules';
import { buildSpecV2Payload } from './components-v2-response';

const NOW = 1798060000000;

const facts: RuleFacts = {
  content: 'Bonjour tout le monde, achat FR.LOL',
  authorName: 'Neo',
  channelName: 'general',
  messageLength: 38,
  authorAgeDays: 2,
  hasAttachment: false,
  isBot: false,
  hour: 23,
  memberRoles: ['membre', 'vip'],
};

const rule: ConditionalRule = {
  id: 'pub',
  name: 'Publicite',
  conditions: [
    { field: 'content', operator: 'contains', value: 'fr.lol' },
    { field: 'authorAgeDays', operator: 'lte', value: 7 },
  ],
  actions: [{ kind: 'supprimer_message' }, { kind: 'avertir' }],
  cooldownSec: 60,
};

describe('V2-124 regles d automatisation conditionnelles - moteur isole', () => {
  it('evalue les operateurs texte, nombre, liste et booleen', () => {
    expect(evaluateCondition({ field: 'content', operator: 'contains', value: 'FR.LOL' }, facts).ok).toBe(true);
    expect(evaluateCondition({ field: 'content', operator: 'contains', value: 'fr.lol', caseSensitive: true }, facts).ok).toBe(false);
    expect(evaluateCondition({ field: 'authorName', operator: 'equals', value: 'neo' }, facts).ok).toBe(true);
    expect(evaluateCondition({ field: 'messageLength', operator: 'gte', value: 20 }, facts).ok).toBe(true);
    expect(evaluateCondition({ field: 'messageLength', operator: 'lte', value: 20 }, facts).ok).toBe(false);
    expect(evaluateCondition({ field: 'memberRoles', operator: 'in', value: ['vip'] }, facts).ok).toBe(true);
    expect(evaluateCondition({ field: 'memberRoles', operator: 'not_in', value: ['vip'] }, facts).ok).toBe(false);
    expect(evaluateCondition({ field: 'isBot', operator: 'equals', value: false }, facts).ok).toBe(true);
    expect(evaluateCondition({ field: 'hasAttachment', operator: 'exists' }, facts).ok).toBe(true);
    expect(evaluateCondition({ field: 'content', operator: 'exists' }, { ...facts, content: '' }).ok).toBe(false);
  });

  it('applique la negation apres l operateur', () => {
    expect(evaluateCondition({ field: 'authorAgeDays', operator: 'gte', value: 30 }, facts).ok).toBe(false);
    expect(evaluateCondition({ field: 'authorAgeDays', operator: 'gte', value: 30, negate: true }, facts).ok).toBe(true);
  });

  it('combine les conditions en mode all ou any', () => {
    expect(evaluateRule(rule, facts).matched).toBe(true);
    expect(evaluateRule({ ...rule, conditions: [...rule.conditions, { field: 'isBot', operator: 'equals', value: true }] }, facts).matched).toBe(false);
    expect(evaluateRule({ ...rule, match: 'any', conditions: [...rule.conditions, { field: 'isBot', operator: 'equals', value: true }] }, facts).matched).toBe(true);
    expect(evaluateRule({ ...rule, conditions: [] }, facts).matched).toBe(false);
  });

  it('produit un dry-run sans action reelle et trace les regles ecartees', () => {
    const plan = planConditionalRules(
      [rule, { id: 'off', name: 'Coupee', enabled: false, conditions: [], actions: [] }, { id: 'vide', name: 'Vide', conditions: [], actions: [] }],
      facts,
      { now: NOW },
    );
    expect(plan.dryRun).toBe(true);
    expect(plan.now).toBe(NOW);
    expect(plan.matched.map((item) => item.ruleId)).toEqual(['pub']);
    expect(plan.matched[0]?.actions).toHaveLength(2);
    expect(plan.skipped.map((item) => item.reason).sort()).toEqual(['aucune_condition', 'desactivee']);
    expect(plan.evaluations.map((item) => item.ruleId)).toEqual(['pub', 'vide']);
  });

  it('respecte le cooldown et calcule l instant de reprise', () => {
    const blocked = planConditionalRules([rule], facts, { now: NOW, lastRunAt: { pub: NOW - 30000 } });
    expect(blocked.matched).toHaveLength(0);
    expect(blocked.skipped[0]).toMatchObject({ ruleId: 'pub', reason: 'cooldown_actif', retryAt: NOW + 30000 });
    const allowed = planConditionalRules([rule], facts, { now: NOW, lastRunAt: { pub: NOW - 61000 } });
    expect(allowed.matched).toHaveLength(1);
  });

  it('ordonne les regles par priorite decroissante', () => {
    const plan = planConditionalRules([{ ...rule, id: 'a', priority: 1 }, { ...rule, id: 'b', priority: 5 }], facts, { now: NOW });
    expect(plan.matched.map((item) => item.ruleId)).toEqual(['b', 'a']);
    expect(ruleActionLabel({ kind: 'avertir' })).toBe('avertir l auteur');
    expect(ruleActionLabel({ kind: 'avertir', label: 'Alerter' })).toBe('Alerter');
    expect(RULE_SKIP_LABELS.cooldown_actif).toBe('cooldown actif');
  });

  it('masque jetons, liens de base et mentions de masse', () => {
    const masked = maskRulePreview('Bearer abcdefghijklmnop et sk_live_1234567890 postgres://user:pass@host/db NT-1A2B-3C4D-5E6F-7A8B chez @everyone !');
    expect(masked).not.toContain('abcdefghijklmnop');
    expect(masked).not.toContain('sk_live_1234567890');
    expect(masked).not.toContain('user:pass');
    expect(masked).not.toContain('1A2B-3C4D');
    expect(masked).not.toContain('@everyone');
    expect(masked).toContain('[masque]');
    expect(defuseRuleMentions('salut @here')).toBe('salut @' + String.fromCharCode(0x200b) + 'here');
  });

  it('produit un embed de repli et un texte V2 borne a 4 000 caracteres', () => {
    const spec = buildRuleDryRunSpec(planConditionalRules([rule], facts, { now: NOW }), { title: 'Test' });
    expect(spec.title).toBe('Test');
    expect(spec.footer).toContain('Dry-run');
    expect(spec.fields?.length).toBe(1);
    expect(spec.v2Text).toContain('Publicite');
    expect((spec.v2Text ?? '').length).toBeLessThanOrEqual(RULE_PREVIEW_MAX);

    const many = Array.from({ length: 80 }, (_, index) => ({ ...rule, id: 'r' + index, name: 'Regle numero ' + index, cooldownSec: 0 }));
    const huge = buildRuleDryRunSpec(planConditionalRules(many, facts, { now: NOW }));
    expect((huge.v2Text ?? '').length).toBe(RULE_PREVIEW_MAX);
    expect((huge.v2Text ?? '').endsWith('\u2026')).toBe(true);
  });

  it('genere un payload Components V2 strict sans content ni embed', () => {
    const payload = buildSpecV2Payload(buildRuleDryRunSpec(planConditionalRules([rule], facts, { now: NOW })), 'automations');
    expect(payload).not.toBeNull();
    expect(payload?.flags).toBe(MessageFlags.IsComponentsV2);
    expect(payload?.content).toBeUndefined();
    expect(payload?.embeds).toBeUndefined();
  });
});
