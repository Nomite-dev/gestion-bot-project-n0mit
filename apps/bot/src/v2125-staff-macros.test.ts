import { describe, expect, it } from 'vitest';
import { MessageFlags } from 'discord.js';
import {
  BUILTIN_STAFF_MACROS,
  STAFF_MACRO_PREVIEW_MAX,
  STAFF_MACRO_RENDER_MAX,
  buildStaffMacroSpec,
  defuseStaffMacroMentions,
  escapeMacroValue,
  extractMacroVariables,
  findStaffMacro,
  normalizeMacroId,
  renderStaffMacro,
  searchStaffMacros,
  validateStaffMacro,
  type StaffMacro,
} from './staff-macros';
import { buildSpecV2Payload } from './components-v2-response';

const ZERO_WIDTH = String.fromCharCode(0x200b);

describe('V2-125 macros staff reutilisables - variables echappees et rendu V2', () => {
  it('extrait les variables dans l ordre et sans doublon', () => {
    expect(extractMacroVariables('a {{membre}} b {{ staff }} c {{membre}}')).toEqual(['membre', 'staff']);
    expect(extractMacroVariables('aucune variable')).toEqual([]);
  });

  it('normalise les identifiants et neutralise les mentions', () => {
    expect(normalizeMacroId('Accusé de Réception !!')).toBe('accuse-de-reception');
    const defused = defuseStaffMacroMentions('@everyone et <@123456> et <@&999999>');
    expect(defused).toContain('@' + ZERO_WIDTH + 'everyone');
    expect(defused).not.toContain('<@123456>');
    expect(defused).not.toContain('<@&999999>');
  });

  it('echappe les valeurs de variables : une ligne, sans controle, bornee', () => {
    const escaped = escapeMacroValue('salut\n@everyone <@123456> ' + 'x'.repeat(400), 50);
    expect(escaped).not.toContain('\n');
    expect(escaped).not.toContain('@everyone');
    expect(escaped).toHaveLength(50);
    expect(escaped.endsWith('\u2026')).toBe(true);
  });

  it('valide les macros d exemple et rejette les cas invalides', () => {
    for (const macro of BUILTIN_STAFF_MACROS) {
      expect(validateStaffMacro(macro), macro.id).toMatchObject({ ok: true, errors: [] });
    }
    expect(validateStaffMacro({ id: 'X', name: '', category: 'support', body: '' }).errors).toEqual(expect.arrayContaining(['identifiant_invalide', 'nom_vide', 'corps_vide']));
    expect(validateStaffMacro({ id: 'ok-id', name: 'N', category: 'support', body: 'Bonjour {{inconnue}}' }).errors).toContain('variable_inconnue:inconnue');
    expect(validateStaffMacro({ id: 'ok-id', name: 'N', category: 'support', body: 'x'.repeat(1801) }).errors).toContain('corps_trop_long');
    expect(validateStaffMacro({ id: 'ok-id', name: 'N', category: 'support', body: 'x' }, { existingIds: ['ok-id'] }).errors).toContain('identifiant_deja_utilise');
    expect(validateStaffMacro({ id: 'ok-id', name: 'N', category: 'inconnue' as never, body: 'x' }).errors).toContain('categorie_inconnue');
    expect(validateStaffMacro({ id: 'ok-id', name: 'N', category: 'support', body: 'x'.repeat(1800) }).ok).toBe(true);
  });

  it('rend une macro complete, partielle ou avec variable inconnue', () => {
    const macro = BUILTIN_STAFF_MACROS[0]!;
    const complete = renderStaffMacro(macro, { membre: 'Lina <@123456789012345678>', ticket: '#42', serveur: 'Nomite', staff: 'Alex' });
    expect(complete.missing).toEqual([]);
    expect(complete.used).toEqual(['membre', 'ticket', 'serveur', 'staff']);
    expect(complete.text).toContain('Lina');
    expect(complete.text).not.toContain('<@123456789012345678>');
    const partial = renderStaffMacro(macro, { membre: 'Lina' });
    expect(partial.missing).toEqual(['ticket', 'serveur', 'staff']);
    expect(partial.text).toContain('[ticket]');
    const inconnue = renderStaffMacro({ id: 'm', name: 'M', category: 'support', body: 'Salut {{membre}} {{zorg}}' }, { membre: 'Lina' });
    expect(inconnue.text).toContain('[zorg]');
  });

  it('borne le rendu a 1900 caracteres et neutralise les mentions du modele', () => {
    const long = renderStaffMacro({ id: 'm', name: 'M', category: 'support', body: 'y'.repeat(5000) }, {});
    expect(long.truncated).toBe(true);
    expect(long.text).toHaveLength(STAFF_MACRO_RENDER_MAX);
    expect(long.text.endsWith('\u2026')).toBe(true);
    const ping = renderStaffMacro({ id: 'm', name: 'M', category: 'support', body: 'Coucou @everyone et {{membre}}' }, { membre: '@here' });
    expect(ping.text).not.toContain('@everyone');
    expect(ping.text).not.toContain('@here');
  });

  it('retrouve et recherche les macros', () => {
    expect(findStaffMacro(BUILTIN_STAFF_MACROS, 'ESCALADE')?.id).toBe('escalade');
    expect(findStaffMacro(BUILTIN_STAFF_MACROS, 'fermeture')?.id).toBe('fermeture');
    expect(findStaffMacro(BUILTIN_STAFF_MACROS, '')).toBeUndefined();
    expect(searchStaffMacros(BUILTIN_STAFF_MACROS, 'motif').map((macro) => macro.id)).toEqual(['fermeture']);
    expect(searchStaffMacros(BUILTIN_STAFF_MACROS, '')).toHaveLength(BUILTIN_STAFF_MACROS.length);
  });

  it('produit un embed de repli et un texte V2 borne', () => {
    const macro: StaffMacro = BUILTIN_STAFF_MACROS[0]!;
    const rendered = renderStaffMacro(macro, { membre: 'Lina', ticket: '#42', serveur: 'Nomite', staff: 'Alex' });
    const spec = buildStaffMacroSpec(rendered, macro);
    expect(spec.title).toBe('Macro staff : Accuse de reception');
    expect(spec.fields).toHaveLength(4);
    expect(spec.footer).toBe('Macro staff');
    expect(spec.v2Text).toContain('Lina');
    expect((spec.v2Text ?? '').length).toBeLessThanOrEqual(STAFF_MACRO_PREVIEW_MAX);
    const long = renderStaffMacro({ id: 'm', name: 'M', category: 'support', body: 'y'.repeat(5000) }, {});
    const huge = buildStaffMacroSpec(long, macro, { title: 'T' });
    expect(huge.title).toBe('T');
    expect((huge.v2Text ?? '').length).toBeLessThanOrEqual(4000);
    expect(huge.footer).toContain('tronquee');
  });

  it('genere un payload Components V2 strict sans content ni embed', () => {
    const macro = BUILTIN_STAFF_MACROS[0]!;
    const rendered = renderStaffMacro(macro, { membre: 'Lina', ticket: '#42', serveur: 'Nomite', staff: 'Alex' });
    const payload = buildSpecV2Payload(buildStaffMacroSpec(rendered, macro), 'tickets');
    expect(payload).not.toBeNull();
    expect(payload?.flags).toBe(MessageFlags.IsComponentsV2);
    expect(payload?.content).toBeUndefined();
    expect(payload?.embeds).toBeUndefined();
  });
});
