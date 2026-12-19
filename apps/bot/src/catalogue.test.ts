import { describe, expect, it } from 'vitest';
import { REGISTRY, SLASH_JSON } from './commands';

interface SlashOption {
  name: string;
  description: string;
  required?: boolean;
}
interface SlashPayload {
  name: string;
  description: string;
  options?: SlashOption[];
}

// Règles de Discord pour les commandes slash : si l'une est violée,
// Discord refuse TOUT l'enregistrement des commandes.
const NAME = /^[-_\p{L}\p{N}]{1,32}$/u;

describe('catalogue de commandes', () => {
  const payloads = SLASH_JSON as SlashPayload[];

  it('contient des commandes', () => {
    expect(REGISTRY.all().length).toBeGreaterThan(0);
    expect(payloads.length).toBe(REGISTRY.all().length);
  });

  it('respecte les limites de Discord (noms, descriptions, options)', () => {
    const problemes: string[] = [];
    for (const c of payloads) {
      if (!NAME.test(c.name) || c.name !== c.name.toLowerCase()) problemes.push(`nom invalide : ${c.name}`);
      if (!c.description || c.description.length > 100) problemes.push(`description invalide : ${c.name}`);
      const options = c.options ?? [];
      if (options.length > 25) problemes.push(`plus de 25 options : ${c.name}`);
      let optionnelVu = false;
      for (const o of options) {
        if (!NAME.test(o.name) || o.name !== o.name.toLowerCase()) problemes.push(`option invalide : ${c.name}/${o.name}`);
        if (!o.description || o.description.length > 100) problemes.push(`description d'option invalide : ${c.name}/${o.name}`);
        if (o.required && optionnelVu) problemes.push(`option obligatoire après une optionnelle : ${c.name}/${o.name}`);
        if (!o.required) optionnelVu = true;
      }
    }
    expect(problemes).toEqual([]);
  });

  it("n'a aucun nom de commande en double dans le payload", () => {
    const noms = payloads.map((c) => c.name);
    expect(new Set(noms).size).toBe(noms.length);
  });

  it('place chaque commande dans une catégorie connue', () => {
    const connues = new Set(REGISTRY.categories().map((c) => c.name));
    const orphelines = REGISTRY.all().filter((c) => !connues.has(c.category)).map((c) => `${c.name} (${c.category})`);
    expect(orphelines).toEqual([]);
  });

  it('ne contient aucune collision détectée par le registre', () => {
    expect(REGISTRY.duplicates).toEqual([]);
  });
});
