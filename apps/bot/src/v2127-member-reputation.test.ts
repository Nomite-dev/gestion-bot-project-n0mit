import { describe, expect, it } from 'vitest';
import { MessageFlags } from 'discord.js';
import {
  DEFAULT_REPUTATION_RULES,
  REPUTATION_PREVIEW_MAX,
  applyReputationEvent,
  buildReputationSpec,
  maskReputationRole,
  maskReputationUser,
  redeemReputationReward,
  splitReputationGrants,
  type ReputationGrant,
  type ReputationProfile,
  type ReputationReward,
} from './member-reputation';
import { buildSpecV2Payload } from './components-v2-response';

const NOW = 1798060000000;
const profile: ReputationProfile = { userId: '123456789012345678', optIn: true, points: 20 };
const tempReward: ReputationReward = { id: 'role-vip', label: 'Role VIP 24 h', cost: 15, kind: 'role_temporaire', roleId: '999888777666555444', durationHours: 24 };

describe('V2-127 reputation membre opt-in et recompenses dynamiques', () => {
  it('credite les points seulement si le membre est opt-in', () => {
    const gain = applyReputationEvent(profile, 'entraide', { now: NOW });
    expect(gain).toMatchObject({ applied: true, pointsBefore: 20, pointsAfter: 23 });
    const noOptIn = applyReputationEvent({ ...profile, optIn: false }, 'entraide', { now: NOW });
    expect(noOptIn).toMatchObject({ applied: false, reason: 'opt_in_absent', pointsAfter: 20 });
    const again = applyReputationEvent({ ...profile, lastEventAt: NOW - 1000 }, 'entraide', { now: NOW });
    expect(again).toMatchObject({ applied: false, reason: 'cooldown', cooldownUntil: NOW + 599000 });
    expect(applyReputationEvent({ ...profile, lastEventAt: NOW - 601000 }, 'entraide', { now: NOW }).applied).toBe(true);
  });

  it('plafonne a zero, gere les regles absentes ou desactivees', () => {
    expect(applyReputationEvent({ ...profile, points: 3, lastEventAt: NOW }, 'sanction', { now: NOW })).toMatchObject({ applied: true, pointsAfter: 0 });
    expect(applyReputationEvent(profile, 'inconnu' as never, { now: NOW }).reason).toBe('regle_absente');
    expect(applyReputationEvent(profile, 'entraide', { now: NOW, rules: [{ event: 'entraide', points: 3, enabled: false }] }).reason).toBe('regle_desactivee');
    expect(DEFAULT_REPUTATION_RULES).toHaveLength(5);
  });

  it('echange une recompense contre des points et cree la gratification', () => {
    const outcome = redeemReputationReward({ points: 20, grants: [] }, tempReward, { now: NOW });
    expect(outcome.ok).toBe(true);
    expect(outcome.pointsAfter).toBe(5);
    expect(outcome.grant).toMatchObject({ rewardId: 'role-vip', roleId: '999888777666555444', grantedAt: NOW, expiresAt: NOW + 24 * 3600000 });
    expect(redeemReputationReward({ points: 3, grants: [] }, tempReward, { now: NOW }).reason).toBe('points_insuffisants');
    expect(redeemReputationReward({ points: 20, grants: [] }, { ...tempReward, enabled: false }, { now: NOW }).reason).toBe('recompense_desactivee');
    expect(redeemReputationReward({ points: 20, grants: [] }, { ...tempReward, cost: 0 }, { now: NOW }).reason).toBe('cout_invalide');
    expect(redeemReputationReward({ points: 20, grants: [] }, { ...tempReward, roleId: undefined }, { now: NOW }).reason).toBe('role_manquant');
    expect(redeemReputationReward({ points: 20, grants: [] }, { ...tempReward, durationHours: undefined }, { now: NOW }).reason).toBe('duree_manquante');
  });

  it('refuse un role deja actif, respecte le cooldown et les roles permanents', () => {
    const first = redeemReputationReward({ points: 20, grants: [] }, tempReward, { now: NOW });
    const grant = first.grant as ReputationGrant;
    expect(redeemReputationReward({ points: 50, grants: [grant] }, tempReward, { now: NOW + 1000 }).reason).toBe('role_deja_actif');
    expect(redeemReputationReward({ points: 50, grants: [grant] }, tempReward, { now: NOW + 24 * 3600000 + 1 }).ok).toBe(true);
    expect(redeemReputationReward({ points: 50, grants: [], cooldowns: { 'role-vip': NOW - 1000 } }, tempReward, { now: NOW, cooldownSec: 3600 }).reason).toBe('cooldown');
    const permanent = redeemReputationReward({ points: 50, grants: [] }, { id: 'perm', label: 'Role permanent', cost: 40, kind: 'role_permanent', roleId: '111222333444555666' }, { now: NOW });
    expect(permanent.ok).toBe(true);
    expect(permanent.grant?.expiresAt).toBeNull();
  });

  it('separe gratifications actives et expirees et liste les roles a retirer', () => {
    const first = redeemReputationReward({ points: 20, grants: [] }, tempReward, { now: NOW });
    const permanent = redeemReputationReward({ points: 50, grants: [] }, { id: 'perm', label: 'Role permanent', cost: 40, kind: 'role_permanent', roleId: '111222333444555666' }, { now: NOW });
    const grants = [first.grant as ReputationGrant, permanent.grant as ReputationGrant];
    expect(splitReputationGrants(grants, NOW + 1000).active).toHaveLength(2);
    const later = splitReputationGrants(grants, NOW + 24 * 3600000 + 1);
    expect(later.expired).toHaveLength(1);
    expect(later.rolesToRemove).toEqual(['999888777666555444']);
    expect(later.active).toHaveLength(1);
  });

  it('masque les identifiants de membre et de role', () => {
    expect(maskReputationUser('123456789012345678')).toBe('123' + String.fromCharCode(0x2026) + '678');
    expect(maskReputationUser('abc')).toBe('***');
    expect(maskReputationRole('999888777666555444')).not.toContain('999888');
    expect(maskReputationRole('ab')).toBe('role masque');
  });

  it('produit un embed de repli et un texte V2 bornes et masques', () => {
    const first = redeemReputationReward({ points: 20, grants: [] }, tempReward, { now: NOW });
    const spec = buildReputationSpec(profile, { points: 20, grants: [first.grant as ReputationGrant] }, { now: NOW, rewards: [tempReward] });
    expect(spec.title).toBe('Reputation membre (opt-in)');
    expect(spec.footer).toBe('Reputation opt-in · identifiants masques');
    expect(spec.fields).toHaveLength(4);
    expect(JSON.stringify(spec)).not.toContain('123456789012345678');
    expect(JSON.stringify(spec)).not.toContain('999888777666555444');
    expect(spec.v2Text).toContain('Role VIP 24 h');
    expect((spec.v2Text ?? '').length).toBeLessThanOrEqual(REPUTATION_PREVIEW_MAX);
    const big = buildReputationSpec({ ...profile, userId: '9'.repeat(30) }, { points: 9999, grants: Array.from({ length: 200 }, (_, index) => ({ rewardId: 'r' + index, roleId: String(100000000000000000 + index), grantedAt: NOW, expiresAt: NOW + 3600000 })) }, { now: NOW, rewards: [tempReward] });
    expect((big.v2Text ?? '').length).toBeLessThanOrEqual(REPUTATION_PREVIEW_MAX);
  });

  it('genere un payload Components V2 strict sans content ni embed', () => {
    const spec = buildReputationSpec(profile, { points: 20, grants: [] }, { now: NOW });
    const payload = buildSpecV2Payload(spec, 'niveau');
    expect(payload).not.toBeNull();
    expect(payload?.flags).toBe(MessageFlags.IsComponentsV2);
    expect(payload?.content).toBeUndefined();
    expect(payload?.embeds).toBeUndefined();
  });
});
