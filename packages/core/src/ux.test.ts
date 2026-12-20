import { describe, expect, it } from 'vitest';
import { buildSetupGuide, inferTone, uxColor, uxTitle } from './ux';

describe('ux — langage visuel et parcours guidé', () => {
  it('associe une couleur et un emoji à chaque tonalité', () => {
    expect(uxColor('success')).toBe(0x2e9e5b);
    expect(uxColor('error')).toBe(0xd93f3f);
    expect(uxTitle('warn', 'Configuration')).toBe('⚠️ Configuration');
  });
  it('déduit la tonalité sans se tromper sur désactivé', () => {
    expect(inferTone('Erreur interne')).toBe('error');
    expect(inferTone('Module désactivé')).toBe('warn');
    expect(inferTone('Sanction enregistrée')).toBe('success');
    expect(inferTone('Statut du serveur')).toBe('info');
  });
  it('construit un parcours FR cohérent avec la prochaine étape', () => {
    const guide = buildSetupGuide([
      { id: 'prefixe', label: 'Préfixe défini', done: true },
      { id: 'logs', label: 'Salon de journal configuré', done: false, hint: 'Lance /logs configurer.' },
    ], 'fr');
    expect(guide.tone).toBe('warn');
    expect(guide.percent).toBe(50);
    expect(guide.nextStep).toBe('logs');
    expect(guide.checklist).toContain('✅ Préfixe défini');
    expect(guide.checklist).toContain('⬜ Salon de journal configuré');
    expect(guide.title).toBe('Configuration à terminer');
    expect(guide.fields[1]?.value).toContain('Lance /logs configurer.');
  });
  it('passe en succès quand toutes les étapes sont faites, en FR et en EN', () => {
    const fr = buildSetupGuide([{ id: 'a', label: 'Prêt', done: true }], 'fr');
    const en = buildSetupGuide([{ id: 'a', label: 'Ready', done: true }], 'en');
    expect(fr.tone).toBe('success');
    expect(fr.nextStep).toBeNull();
    expect(fr.footer).toContain('/aide');
    expect(en.title).toBe('Setup complete');
    expect(en.footer).toContain('/help');
  });
});
