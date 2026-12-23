import { describe, expect, it } from 'vitest';
import { MessageFlags } from 'discord.js';
import {
  ANNOUNCEMENT_PLANNER_PREVIEW_MAX,
  announcementDedupKey,
  buildAnnouncementPlanSpec,
  checkAnnouncementPermissions,
  maskAnnouncementText,
  nextOccurrenceAt,
  planAnnouncements,
  type AnnouncementItem,
  type ChannelAccess,
} from './announcement-planner';
import { buildSpecV2Payload } from './components-v2-response';

const NOW = Date.parse('2026-12-24T10:00:00Z');
const DAY = 86400000;
const access: Record<string, ChannelAccess> = {
  '111': { channelId: '111', view: true, send: true, embedLinks: true, mentionEveryone: false },
};
const base: Omit<AnnouncementItem, 'id' | 'dueAt'> = {
  kind: 'annonce',
  channelId: '111',
  content: 'Maintenance ce soir',
  recurrence: 'unique',
};

const items: AnnouncementItem[] = [
  { ...base, id: 'a', dueAt: NOW + 600000, content: 'Maintenance ce soir @everyone' },
  { ...base, id: 'b', kind: 'rappel', dueAt: NOW + 1800000, content: 'Rappel : lot a 20 h' },
  { ...base, id: 'c', dueAt: NOW + 600000, content: 'Maintenance ce soir @everyone' },
  { ...base, id: 'd', dueAt: NOW + 600000, content: '   ' },
  { ...base, id: 'e', dueAt: NOW + 600000, content: 'Deja vue', dedupKey: 'k-connue' },
  { ...base, id: 'f', dueAt: NOW + 3 * 3600000, content: 'Trop loin' },
  { ...base, id: 'g', dueAt: NOW - 20 * 60000, content: 'Trop tard' },
  { ...base, id: 'h', channelId: '222', dueAt: NOW + 600000, content: 'Salon inconnu' },
  { ...base, id: 'i', dueAt: NOW + 600000, content: 'Ping general', mentionEveryone: true },
];

describe('V2-126 planificateur d annonces et rappels dedupliques', () => {
  it('ne retient que les echeances dues et valides', () => {
    const plan = planAnnouncements(items, { now: NOW, seen: ['k-connue'], access });
    expect(plan.due.map((entry) => entry.item.id).sort()).toEqual(['a', 'b']);
    expect(plan.due[0]?.dedupKey).toContain('annonce');
    expect(plan.due[1]?.dedupKey).toContain('rappel');
    expect(plan.checkedPermissions).toBe(4);
  });

  it('classe chaque echeance ecartee par motif', () => {
    const plan = planAnnouncements(items, { now: NOW, seen: ['k-connue'], access });
    const reasons = Object.fromEntries(plan.skipped.map((entry) => [entry.id, entry.reason]));
    expect(reasons).toEqual({
      c: 'doublon',
      d: 'contenu_vide',
      e: 'deja_envoyee',
      f: 'hors_horizon',
      g: 'en_retard',
      h: 'permissions',
      i: 'permissions',
    });
  });

  it('respecte la limite par execution et la cle anti-doublon explicite', () => {
    const limited = planAnnouncements(items, { now: NOW, access, maxPerRun: 1 });
    expect(limited.due.map((entry) => entry.item.id)).toEqual(['a']);
    expect(limited.skipped.some((entry) => entry.id === 'b' && entry.reason === 'limite')).toBe(true);
    expect(announcementDedupKey({ ...base, id: 'z', dueAt: NOW, dedupKey: '  ma-cle  ' })).toBe('ma-cle');
    expect(announcementDedupKey({ ...base, id: 'z', dueAt: NOW, recurrence: 'quotidien' })).toContain('@' + String(NOW));
  });

  it('controle les permissions du salon cible', () => {
    expect(checkAnnouncementPermissions({ ...base, id: 'x', dueAt: NOW, mentionEveryone: true }, access['111']!).missing).toEqual(['mention_everyone_refusee']);
    expect(checkAnnouncementPermissions({ ...base, id: 'x', dueAt: NOW }, { channelId: '1', view: false, send: false, embedLinks: false, archived: true }).missing).toEqual(['salon_inaccessible', 'envoi_refuse', 'liens_embed_refuses', 'salon_archive']);
    expect(checkAnnouncementPermissions({ ...base, id: 'x', dueAt: NOW }, access['111']!).ok).toBe(true);
  });

  it('calcule les recurrences quotidienne, hebdomadaire et mensuelle', () => {
    expect(nextOccurrenceAt(NOW, 'unique', NOW)).toBeNull();
    expect(nextOccurrenceAt(NOW - 2 * DAY, 'quotidien', NOW)).toBe(NOW + DAY);
    expect(nextOccurrenceAt(NOW, 'hebdomadaire', NOW)).toBe(NOW + 7 * DAY);
    const monthly = nextOccurrenceAt(NOW, 'mensuel', NOW);
    expect(monthly).not.toBeNull();
    expect(new Date(monthly as number).toISOString()).toBe('2027-01-24T10:00:00.000Z');
    expect(nextOccurrenceAt(Number.NaN, 'quotidien', NOW)).toBeNull();
    const plan = planAnnouncements([{ ...base, id: 'rec', dueAt: NOW + 60000, recurrence: 'quotidien', content: 'Quotidien' }], { now: NOW, access });
    expect(plan.due).toHaveLength(1);
    expect(plan.recurrences).toEqual([{ id: 'rec', nextAt: NOW + 60000 + DAY }]);
  });

  it('masque et borne le contenu des annonces', () => {
    const masked = maskAnnouncementText('Salut @everyone ' + 'x'.repeat(500), 60);
    expect(masked).not.toContain('@everyone');
    expect(masked).toHaveLength(60);
    expect(masked.endsWith('\u2026')).toBe(true);
  });

  it('produit un embed de repli et un texte V2 borne', () => {
    const plan = planAnnouncements(items, { now: NOW, seen: ['k-connue'], access });
    const spec = buildAnnouncementPlanSpec(plan, { title: 'Plan' });
    expect(spec.title).toBe('Plan');
    expect(spec.footer).toBe('Anti-doublon actif · permissions verifiees');
    expect(spec.fields).toHaveLength(2);
    expect(spec.v2Text).toContain('Maintenance ce soir');
    expect(spec.v2Text).toContain('Rappel');
    expect((spec.v2Text ?? '').length).toBeLessThanOrEqual(ANNOUNCEMENT_PLANNER_PREVIEW_MAX);
    const many = Array.from({ length: 120 }, (_, index) => ({ ...base, id: 'n' + index, dueAt: NOW + index, content: 'Contenu long ' + 'z'.repeat(120) }));
    const huge = buildAnnouncementPlanSpec(planAnnouncements(many, { now: NOW, access, maxPerRun: 50 }));
    expect((huge.v2Text ?? '').length).toBeLessThanOrEqual(ANNOUNCEMENT_PLANNER_PREVIEW_MAX);
  });

  it('genere un payload Components V2 strict sans content ni embed', () => {
    const plan = planAnnouncements(items, { now: NOW, seen: ['k-connue'], access });
    const payload = buildSpecV2Payload(buildAnnouncementPlanSpec(plan), 'annonces');
    expect(payload).not.toBeNull();
    expect(payload?.flags).toBe(MessageFlags.IsComponentsV2);
    expect(payload?.content).toBeUndefined();
    expect(payload?.embeds).toBeUndefined();
  });
});
