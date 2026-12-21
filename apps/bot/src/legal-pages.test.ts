import { describe, expect, it } from 'vitest';
import { LEGAL_PAGE_PATHS, legalPageForPath, privacyHtml, termsHtml } from './legal-pages';
import { RETENTION_POLICY_DAYS } from './data-retention';

describe('pages legales V2-56', () => {
  it('sert la confidentialite avec les durees de retention', () => {
    const page = legalPageForPath('/confidentialite');
    expect(page).not.toBeNull();
    expect(page!.kind).toBe('privacy');
    expect(page!.html).toContain('Politique de confidentialité');
    expect(page!.html).toContain('Durées de conservation');
    expect(page!.html).toContain(String(RETENTION_POLICY_DAYS.auditLogs) + ' jours');
    expect(privacyHtml()).toContain('export');
    expect(privacyHtml()).toContain('suppression');
    expect(legalPageForPath('/privacy')!.kind).toBe('privacy');
  });

  it('sert les conditions et gere les alias', () => {
    const page = legalPageForPath('/conditions');
    expect(page).not.toBeNull();
    expect(page!.kind).toBe('terms');
    expect(page!.html).toContain('Conditions d utilisation');
    expect(termsHtml()).toContain('Droit applicable');
    expect(legalPageForPath('/terms')!.kind).toBe('terms');
    expect(legalPageForPath('/')).toBeNull();
    expect(LEGAL_PAGE_PATHS.privacy).toBe('/confidentialite');
  });
});
