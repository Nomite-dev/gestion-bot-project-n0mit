import { describe, expect, it } from 'vitest';
import { RepeatTracker, capsRatio, checkMessage, normalize, type AutomodRules } from './engine';

const base: AutomodRules = {
  blockInvites: true,
  blockLinks: false,
  bannedWords: ['arnaque', 'crypto gratuit'],
  maxMentions: 4,
  maxCapsPercent: 70,
  capsMinLength: 10,
};

describe('normalize et capsRatio', () => {
  it('enlève accents et majuscules', () => {
    expect(normalize('Àrnàqué ICI')).toBe('arnaque ici');
  });

  it('calcule le pourcentage de majuscules', () => {
    expect(capsRatio('BONJOUR')).toBe(100);
    expect(capsRatio('bonjour')).toBe(0);
    expect(capsRatio('BONjour')).toBe(50);
    expect(capsRatio('12345')).toBe(0);
  });
});

describe('checkMessage', () => {
  it('laisse passer un message normal', () => {
    expect(checkMessage('Salut tout le monde, ça va ?', 0, base)).toBeNull();
  });

  it('ignore les messages vides', () => {
    expect(checkMessage('   ', 10, base)).toBeNull();
  });

  it('bloque une invitation Discord', () => {
    const v = checkMessage('Rejoins https://discord.gg/abcdef', 0, base);
    expect(v?.rule).toBe('invitation');
  });

  it('bloque un lien seulement si la règle est active', () => {
    expect(checkMessage('Voir https://exemple.fr/page', 0, base)).toBeNull();
    expect(checkMessage('Voir https://exemple.fr/page', 0, { ...base, blockLinks: true })?.rule).toBe('lien');
  });

  it('trouve un mot interdit sans tenir compte des accents ni des majuscules', () => {
    expect(checkMessage('C est une ARNAQUÉ evidente', 0, base)?.rule).toBe('mot');
    expect(checkMessage('viens pour du CRYPTO GRATUIT', 0, base)?.rule).toBe('mot');
  });

  it('déclenche la règle des mentions au seuil exact', () => {
    expect(checkMessage('coucou', 3, base)).toBeNull();
    expect(checkMessage('coucou', 4, base)?.rule).toBe('mentions');
  });

  it('déclenche la règle des majuscules seulement sur un texte assez long', () => {
    expect(checkMessage('STOP', 0, base)).toBeNull();
    expect(checkMessage('ARRÊTE TOUT DE SUITE', 0, base)?.rule).toBe('majuscules');
  });

  it('une limite de majuscules à 100 désactive la règle', () => {
    expect(checkMessage('ARRÊTE TOUT DE SUITE', 0, { ...base, maxCapsPercent: 100 })).toBeNull();
  });

  it('une liste de mots vide ne bloque rien', () => {
    expect(checkMessage('arnaque', 0, { ...base, bannedWords: [] })).toBeNull();
  });
});

describe('RepeatTracker', () => {
  it('compte les messages identiques dans la fenêtre', () => {
    const t = new RepeatTracker(60_000);
    expect(t.hit('a', 'coucou', 0)).toBe(1);
    expect(t.hit('a', 'Coucou ', 10_000)).toBe(2);
    expect(t.hit('a', 'coucou', 20_000)).toBe(3);
  });

  it('un texte différent repart de zéro', () => {
    const t = new RepeatTracker(60_000);
    t.hit('a', 'coucou', 0);
    expect(t.hit('a', 'autre chose', 1_000)).toBe(1);
  });

  it('oublie les messages sortis de la fenêtre', () => {
    const t = new RepeatTracker(10_000);
    t.hit('a', 'coucou', 0);
    expect(t.hit('a', 'coucou', 11_000)).toBe(1);
  });

  it('sépare les clés et se vide après reset ou prune', () => {
    const t = new RepeatTracker(1_000);
    t.hit('a', 'x', 0);
    expect(t.hit('b', 'x', 0)).toBe(1);
    t.reset('a');
    expect(t.hit('a', 'x', 1)).toBe(1);
    t.prune(5_000);
    expect(t.hit('a', 'x', 5_001)).toBe(1);
  });
});
