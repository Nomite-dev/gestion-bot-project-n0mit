import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LADDER,
  PERMISSION_LABEL,
  actionFailureReason,
  activationMessage,
  describeStep,
  discordFailureReason,
  escalationMessage,
  findByShortId,
  formatMinutes,
  missingPermissions,
  normalizeLadder,
  removeStep,
  requiredPermission,
  shortId,
  stepFor,
  upsertStep,
  type StepPermission,
} from './ladder';

describe('stepFor', () => {
  it('ne déclenche que sur un seuil exact', () => {
    expect(stepFor(DEFAULT_LADDER, 2)).toEqual(null);
    expect(stepFor(DEFAULT_LADDER, 3)?.action).toBe('timeout');
    expect(stepFor(DEFAULT_LADDER, 4)).toEqual(null);
    expect(stepFor(DEFAULT_LADDER, 5)?.action).toBe('kick');
    expect(stepFor(DEFAULT_LADDER, 7)?.action).toBe('ban');
    expect(stepFor(DEFAULT_LADDER, 8)).toEqual(null);
  });
  it('ne fait rien avec une échelle vide', () => {
    expect(stepFor([], 3)).toEqual(null);
  });
});

describe('normalizeLadder', () => {
  it('trie les paliers et garde le dernier par seuil', () => {
    const out = normalizeLadder([
      { warns: 5, action: 'kick' },
      { warns: 3, action: 'timeout', minutes: 10 },
      { warns: 5, action: 'ban' },
    ]);
    expect(out.map((s) => s.warns)).toEqual([3, 5]);
    expect(out[1]?.action).toBe('ban');
  });
  it('borne la durée et écarte les seuils invalides', () => {
    const out = normalizeLadder([
      { warns: 0, action: 'ban' },
      { warns: 2, action: 'timeout', minutes: 999999 },
      { warns: 4, action: 'timeout', minutes: -5 },
    ]);
    expect(out.length).toBe(2);
    expect(out[0]?.minutes).toBe(40320);
    expect(out[1]?.minutes).toBe(1);
  });
  it('par défaut, une exclusion dure une heure', () => {
    expect(normalizeLadder([{ warns: 2, action: 'timeout' }])[0]?.minutes).toBe(60);
  });
});

describe('upsertStep et removeStep', () => {
  it('remplace un palier existant', () => {
    const out = upsertStep(DEFAULT_LADDER, { warns: 3, action: 'kick' });
    expect(out.find((s) => s.warns === 3)?.action).toBe('kick');
    expect(out.length).toBe(3);
  });
  it('ajoute puis retire', () => {
    const added = upsertStep(DEFAULT_LADDER, { warns: 10, action: 'ban' });
    expect(added.length).toBe(4);
    expect(removeStep(added, 10).length).toBe(3);
  });
});

describe('affichage', () => {
  it('décrit un palier', () => {
    expect(describeStep({ warns: 3, action: 'timeout', minutes: 90 })).toBe('3 avertissements → exclusion temporaire de 90 min');
    expect(describeStep({ warns: 7, action: 'ban' })).toBe('7 avertissements → bannissement');
  });
  it('formate les durées', () => {
    expect(formatMinutes(30)).toBe('30 min');
    expect(formatMinutes(120)).toBe('2 h');
    expect(formatMinutes(2880)).toBe('2 j');
  });
});

describe('identifiants courts', () => {
  const rows = [{ id: 'cm1abc123def' }, { id: 'cm1xyz987ghi' }];
  it('prend les 6 derniers caractères', () => {
    expect(shortId('cm1abc123def')).toBe('123def');
  });
  it('retrouve une sanction unique', () => {
    expect(findByShortId(rows, '123def')?.id).toBe('cm1abc123def');
    expect(findByShortId(rows, '`987GHI`')?.id).toBe('cm1xyz987ghi');
  });
  it('refuse un identifiant trop court, absent ou ambigu', () => {
    expect(findByShortId(rows, 'ef')).toEqual(null);
    expect(findByShortId(rows, 'zzzzzz')).toEqual(null);
    expect(findByShortId([{ id: 'a123456' }, { id: 'b123456' }], '123456')).toEqual(null);
  });
});

describe('normalizeLadder — données corrompues', () => {
  it('ignore une action inconnue et une durée non finie', () => {
    const out = normalizeLadder([
      { warns: 2, action: 'timeout', minutes: Number.NaN },
      { warns: 3, action: 'mute' as never },
      { warns: 4, action: 'kick' },
    ]);
    expect(out).toEqual([
      { warns: 2, action: 'timeout', minutes: 60 },
      { warns: 4, action: 'kick' },
    ]);
  });
  it('refuse aussi une durée infinie', () => {
    expect(normalizeLadder([{ warns: 2, action: 'timeout', minutes: Infinity }])[0]?.minutes).toBe(60);
  });
});

describe('stepFor — bornes', () => {
  it('refuse un compteur négatif, nul ou non entier', () => {
    expect(stepFor(DEFAULT_LADDER, -3)).toBeNull();
    expect(stepFor(DEFAULT_LADDER, 0)).toBeNull();
    expect(stepFor(DEFAULT_LADDER, 3.5)).toBeNull();
    expect(stepFor(DEFAULT_LADDER, Number.NaN)).toBeNull();
  });
});

describe('permissions des paliers', () => {
  it('associe chaque action à la permission et au libellé Discord corrects', () => {
    expect(requiredPermission('timeout')).toBe('ModerateMembers');
    expect(requiredPermission('kick')).toBe('KickMembers');
    expect(requiredPermission('ban')).toBe('BanMembers');
    expect(PERMISSION_LABEL.ModerateMembers).toBe('Exclure temporairement des membres');
  });
  it('liste les permissions manquantes sans doublon', () => {
    const missing = missingPermissions(
      [...DEFAULT_LADDER, { warns: 9, action: 'ban' }],
      (p) => p === 'KickMembers',
    );
    expect(missing).toEqual(['ModerateMembers', 'BanMembers']);
  });
  it('ne signale rien quand le bot a toutes les permissions', () => {
    expect(missingPermissions(DEFAULT_LADDER, () => true)).toEqual([]);
  });
});

describe('raisons d’échec et messages de retour', () => {
  it('explique précisément l’absence du membre, la permission ou la hiérarchie', () => {
    expect(actionFailureReason('kick', { memberFound: false })).toBe('membre absent du serveur');
    expect(actionFailureReason('ban', { memberFound: true, botHasPermission: false })).toContain('Bannir des membres');
    expect(actionFailureReason('timeout', { botHasPermission: true, hierarchyOk: false })).toBe('rôle du bot trop bas dans la hiérarchie');
    expect(actionFailureReason('kick', {})).toBe('hiérarchie ou permissions insuffisantes');
  });
  it('distingue sanction appliquée, non inscrite ou non appliquée', () => {
    const step = { warns: 3, action: 'timeout' as const, minutes: 60 };
    expect(escalationMessage(step, { applied: true, recorded: true })).toContain('appliquée et inscrite');
    expect(escalationMessage(step, { applied: true, recorded: false })).toContain('non inscrite au dossier');
    expect(escalationMessage(step, { applied: false, why: 'membre absent du serveur' })).toContain('Non appliquée (membre absent du serveur)');
    expect(escalationMessage(step, { applied: false })).toContain('raison inconnue');
  });
  it('transforme un refus Discord en échec explicite, jamais en succès', () => {
    const step = { warns: 7, action: 'ban' as const };
    const why = discordFailureReason('ban', { code: 50013, message: 'Missing Permissions' });
    expect(why).toContain('Bannir des membres');
    expect(why).toContain('hiérarchie');
    const msg = escalationMessage(step, { applied: false, why });
    expect(msg).toContain('Non appliquée');
    expect(msg).not.toContain('appliquée et inscrite');
  });
  it('classe également membre absent, accès manquant et erreur inconnue', () => {
    expect(discordFailureReason('kick', { code: 10007 })).toBe('membre absent du serveur');
    expect(discordFailureReason('timeout', new Error('Missing Access'))).toContain('Exclure temporairement');
    expect(discordFailureReason('kick', new Error('boom'))).toContain('refus de Discord');
  });
  it('annonce les permissions manquantes à l’activation', () => {
    const perms = new Set<StepPermission>(['ModerateMembers', 'KickMembers']);
    const msg = activationMessage(true, DEFAULT_LADDER, perms);
    expect(msg).toContain('Bannir des membres');
    expect(msg).toContain('échoueront');
    expect(activationMessage(true, DEFAULT_LADDER, new Set(['ModerateMembers', 'KickMembers', 'BanMembers']))).toContain('dispose des permissions nécessaires');
    expect(activationMessage(true, DEFAULT_LADDER, null)).toContain('Impossible de vérifier');
    expect(activationMessage(false, DEFAULT_LADDER, perms)).toBe('Sanctions automatiques désactivées.');
  });
});
