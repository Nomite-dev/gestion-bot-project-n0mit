import { describe, expect, it } from 'vitest';
import { SLASH_JSON, capFirst, polishFr, toEmbed } from './commands';
import { embedCharterColor } from './embed-charter';

describe('affichage français', () => {
  it('corrige accents, apostrophes et ponctuation sans casser les lignes', () => {
    expect(polishFr('Resultat : operation reussie...')).toBe('Résultat : opération réussie…');
    expect(polishFr('Tu n as pas d aide')).toBe('Tu n’as pas d’aide');
    expect(polishFr('Ligne 1\nLigne 2')).toBe('Ligne 1\nLigne 2');
    expect(polishFr('Un succes avec deja du texte')).toBe('Un succès avec déjà du texte');
  });

  it('met une majuscule initiale aux titres et champs', () => {
    expect(capFirst('resultat')).toBe('Résultat');
    expect(capFirst('proprietaire')).toBe('Propriétaire');
    expect(capFirst('SHA-256')).toBe('SHA-256');
  });

  it('produit un embed cohérent en conservant les retours à la ligne', () => {
    const embed = toEmbed({
      title: 'moderation',
      description: 'Première ligne\nDeuxième ligne avec deja du texte',
      footer: 'Extensions chargees',
      fields: [{ name: 'roles', value: 'Aucun membre trouve.' }],
    });
    expect(embed.data.title).toBe('🛡️ Modération');
    expect(embed.data.color).toBe(embedCharterColor('moderation'));
    expect(embed.data.description).toBe('Première ligne\nDeuxième ligne avec déjà du texte');
    expect(embed.data.footer?.text).toBe('Extensions chargées');
    expect(embed.data.fields?.[0]?.name).toBe('Rôles');
    expect(embed.data.fields?.[0]?.value).toBe('Aucun membre trouvé.');
  });

  it('garde des libellés visibles accentués dans le catalogue slash', () => {
    const payloads = SLASH_JSON as Array<{ name: string; description: string; options?: Array<{ name: string; description: string }> }>;
    const textes = payloads.flatMap((c) => [c.description, ...(c.options ?? []).map((o) => o.description)]);
    const anciens = /(?:\b(?:Prefixe|Duree|Resultat|Operation|Proprietaire|Utilite|Roles|Egalite|Debannissement)\b|\bMembre a\b|\bRôle a\b|\bRôle ajoute\b|\bAucun membre trouve\b|\bdeja\b|\bapres\b|\bdefaut\b)/;
    expect(textes.filter((t) => anciens.test(t))).toEqual([]);
  });

  it('ne renomme aucun nom technique de commande ou d option', () => {
    const payloads = SLASH_JSON as Array<{ name: string; options?: Array<{ name: string }> }>;
    const role = payloads.find((c) => c.name === 'role');
    expect(role?.options?.map((o) => o.name)).toContain('role');
    expect(payloads.find((c) => c.name === 'prefixe')).toBeTruthy();
    expect(payloads.find((c) => c.name === 'giveaway')?.options?.map((o) => o.name)).toContain('duree');
    expect(payloads.find((c) => c.name === 'automod')?.options?.map((o) => o.name)).toContain('etat');
  });
});
