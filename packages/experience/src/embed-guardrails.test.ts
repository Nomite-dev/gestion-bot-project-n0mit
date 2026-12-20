import { describe, expect, it } from 'vitest';
import {
  EMBED_GUARD_LIMITS,
  EMBED_PRESETS,
  applyEmbedPreset,
  getEmbedPreset,
  guardEmbed,
} from './embed-guardrails';
import { experienceColor } from './tone';

describe('V2-18 — garde-fous de mise en forme des embeds', () => {
  it('laisse intact un embed déjà propre et valide', () => {
    const result = guardEmbed({
      title: 'Annonce', description: 'Texte propre', color: 0x2f62f0, author: 'Nomite', footer: 'Pied',
      fields: [{ name: 'Statut', value: 'OK', inline: true }], timestamp: '2026-12-20T12:00:00.000Z',
    });
    expect(result.ok).toBe(true);
    expect(result.changed).toBe(false);
    expect(result.embed).toEqual({
      title: 'Annonce', description: 'Texte propre', color: 0x2f62f0, author: 'Nomite', footer: 'Pied',
      fields: [{ name: 'Statut', value: 'OK', inline: true }], timestamp: '2026-12-20T12:00:00.000Z',
    });
    expect(result.issues).toEqual([]);
    expect(result.characterCount).toBeLessThanOrEqual(EMBED_GUARD_LIMITS.totalCharacters);
  });

  it('tronque titre, description et champs aux limites Discord', () => {
    const result = guardEmbed({
      title: 'T'.repeat(300),
      description: 'D'.repeat(5000),
      fields: [{ name: 'N'.repeat(300), value: 'V'.repeat(1200) }],
    });
    expect(result.ok).toBe(true);
    expect(result.embed.title.length).toBe(256);
    expect(result.embed.title.endsWith('…')).toBe(true);
    expect(result.embed.description.length).toBe(4096);
    expect(result.embed.fields[0]?.name.length).toBe(256);
    expect(result.embed.fields[0]?.value.length).toBe(1024);
    expect(result.issues.map((issue) => issue.code)).toEqual(expect.arrayContaining([
      'title_truncated', 'description_truncated', 'field_name_truncated', 'field_value_truncated',
    ]));
  });

  it('limite à 25 champs, nettoie couleur, date et champs vides', () => {
    const manyFields = Array.from({ length: 30 }, (_, index) => ({ name: 'Champ ' + (index + 1), value: 'ok' }));
    const result = guardEmbed({ title: 'Limites', fields: manyFields, color: '#2e9e5b', timestamp: 'invalide' });
    expect(result.ok).toBe(true);
    expect(result.embed.fields.length).toBe(EMBED_GUARD_LIMITS.fields);
    expect(result.embed.color).toBe(0x2e9e5b);
    expect(result.embed.timestamp).toBeNull();
    expect(result.issues.map((issue) => issue.code)).toEqual(expect.arrayContaining(['fields_limited', 'invalid_timestamp']));

    const invalid = guardEmbed({ title: 'Couleur', color: 'rouge', fields: [{ name: '', value: 'x' }, { name: 'Valide', value: 'oui' }] });
    expect(invalid.embed.color).toBeNull();
    expect(invalid.embed.fields).toHaveLength(1);
    expect(invalid.issues.map((issue) => issue.code)).toEqual(expect.arrayContaining(['invalid_color', 'empty_fields_removed']));
  });

  it('neutralise @everyone et @here, et signale un embed vide', () => {
    const mentions = guardEmbed({
      description: '@everyone venez @here lire',
      fields: [{ name: '@here', value: '@everyone' }],
    });
    expect(mentions.ok).toBe(true);
    expect(mentions.embed.description).not.toContain('@everyone');
    expect(mentions.embed.description).not.toContain('@here');
    expect(mentions.embed.fields[0]?.name).not.toContain('@here');
    expect(mentions.embed.fields[0]?.value).not.toContain('@everyone');

    const empty = guardEmbed({ title: '   ', description: '', fields: [{ name: '', value: '' }] });
    expect(empty.ok).toBe(false);
    expect(empty.issues.map((issue) => issue.code)).toContain('embed_empty');
  });

  it('applique les presets d’embed cohérents', () => {
    expect(EMBED_PRESETS.length).toBeGreaterThanOrEqual(4);
    const preset = getEmbedPreset('avertissement');
    expect(preset?.tone).toBe('warn');
    expect(preset?.color).toBe(experienceColor('warn'));
    const applied = applyEmbedPreset('confirmation', { description: 'Action enregistrée' });
    expect(applied.ok).toBe(true);
    expect(applied.embed.title).toBe('Confirmation');
    expect(applied.embed.color).toBe(experienceColor('success'));
    expect(applied.embed.footer).toBe('n0mit GestionBot -Ext');
    const unknown = applyEmbedPreset('inconnu', { description: 'Bonjour' });
    expect(unknown.embed.description).toBe('Bonjour');
  });

  it('respecte la limite globale de 6000 caractères', () => {
    const fields = Array.from({ length: 25 }, (_, index) => ({ name: 'Champ ' + (index + 1), value: 'x'.repeat(300) }));
    const result = guardEmbed({ title: 'Global', description: 'd'.repeat(4000), fields });
    expect(result.ok).toBe(true);
    expect(result.characterCount).toBeLessThanOrEqual(6000);
    expect(result.issues.map((issue) => issue.code)).toContain('total_characters_trimmed');
  });
});
