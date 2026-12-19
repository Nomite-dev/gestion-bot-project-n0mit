import { describe, expect, it } from 'vitest';
import { addField, canSend, clamp, emptyDraft, parseColor, setText, summary } from './draft';

describe('parseColor', () => {
  it('accepte les codes hexadécimaux avec ou sans dièse', () => {
    expect(parseColor('#ff8800')).toBe(0xff8800);
    expect(parseColor('2F62F0')).toBe(0x2f62f0);
  });

  it('accepte les noms de couleurs', () => {
    expect(parseColor('rouge')).toBe(0xe74c3c);
    expect(parseColor(' Bleu ')).toBe(0x2f62f0);
  });

  it('refuse ce qui n est ni un nom ni un hexadécimal', () => {
    expect(parseColor('')).toBeNull();
    expect(parseColor('#fff')).toBeNull();
    expect(parseColor('pas une couleur')).toBeNull();
  });
});

describe('setText et clamp', () => {
  it('tronque à la limite demandée', () => {
    expect(clamp('abcdef', 3)).toBe('abc');
    expect(clamp('abc', 10)).toBe('abc');
  });

  it('tronque le titre à 256 caractères et nettoie les espaces autour', () => {
    const long = 'x'.repeat(300);
    const d = setText(emptyDraft(), 'title', '  ' + long + '  ');
    expect(d.title.length).toBe(256);
  });

  it('un texte vide efface le champ', () => {
    const d = setText(setText(emptyDraft(), 'title', 'Salut'), 'title', '   ');
    expect(d.title).toBe('');
  });

  it('ne modifie pas le brouillon de départ', () => {
    const base = emptyDraft();
    setText(base, 'description', 'texte');
    expect(base.description).toBe('');
  });
});

describe('addField', () => {
  it('ajoute un champ propre', () => {
    const d = addField(emptyDraft(), '  Règles ', '  Sois sage ');
    expect(d?.fields).toEqual([{ name: 'Règles', value: 'Sois sage', inline: false }]);
  });

  it('refuse un nom ou une valeur vide', () => {
    expect(addField(emptyDraft(), '', 'valeur')).toBeNull();
    expect(addField(emptyDraft(), 'nom', '   ')).toBeNull();
  });

  it('refuse au-delà de 25 champs', () => {
    let d = emptyDraft();
    for (let i = 0; i < 25; i++) d = addField(d, 'champ ' + i, 'valeur')!;
    expect(d.fields.length).toBe(25);
    expect(addField(d, 'encore', 'valeur')).toBeNull();
  });

  it('tronque nom et valeur aux limites Discord', () => {
    const d = addField(emptyDraft(), 'n'.repeat(400), 'v'.repeat(2000));
    expect(d?.fields[0]?.name.length).toBe(256);
    expect(d?.fields[0]?.value.length).toBe(1024);
  });
});

describe('canSend et summary', () => {
  it('un brouillon vide ne part pas', () => {
    expect(canSend(emptyDraft())).toBe(false);
    expect(summary(emptyDraft())).toBe('vide');
  });

  it('un titre ou un champ suffit', () => {
    expect(canSend(setText(emptyDraft(), 'title', 'Annonce'))).toBe(true);
    expect(canSend(addField(emptyDraft(), 'A', 'B')!)).toBe(true);
  });

  it('le résumé liste ce qui est rempli', () => {
    const d = { ...setText(emptyDraft(), 'title', 'T'), color: 0xe74c3c };
    expect(summary(d)).toBe('titre, couleur');
  });
});
