import { describe, expect, it, vi } from 'vitest';
import { redactSecrets, sanitizeErrorText } from '../../../packages/core/src/observability';
import { maskPartnerKey, MemoryPartnerCursorStore } from '../../../packages/victor-hugo-partners/src/index';
import { createVictorHugoPartnersRuntime, type PartnersClientLike } from './partners-vh-runtime';
import { scrubPartnerSecrets } from './partners-command';
import { buildPanelV220Snapshot, safePanelText } from './panel-v220';

const KEY = ['vhp', 'stricte', 'v236', 'cle'].join('_');
const MASK = 'vhp_••••••••';

describe('V2-36 — masquage strict de VH_PARTNER_KEY', () => {
  it('masque toute clé vhp_ dans la rédaction core et les erreurs HTTP', () => {
    const redacted = redactSecrets({ message: 'refus ' + KEY, authorization: 'Bearer ' + KEY });
    expect(JSON.stringify(redacted)).not.toContain(KEY);
    expect(JSON.stringify(redacted)).toContain('[REDACTED]');
    expect(sanitizeErrorText(new Error('API: ' + KEY))).not.toContain(KEY);
  });

  it('conserve le masque vhp_ et ne laisse aucune clé dans le snapshot panneau', () => {
    expect(maskPartnerKey(KEY)).toBe(MASK);
    expect(safePanelText('Erreur brute ' + KEY)).not.toContain(KEY);
    const snapshot = buildPanelV220Snapshot({
      partners: {
        configured: true,
        keyMasked: KEY,
        lastError: 'cle ' + KEY + ' Authorization: Bearer ' + KEY,
        requests: [],
        links: [],
      },
    });
    expect(snapshot.partners.keyMasked).toBe(MASK);
    const text = JSON.stringify(snapshot);
    expect(text).not.toContain(KEY);
    expect(text).toContain('[REDACTED]');
  });

  it('masque la clé dans lastError du runtime, y compris derrière Bearer', async () => {
    const client = {
      getEvents: vi.fn(async () => {
        throw new Error('401 cle ' + KEY + ' Authorization: Bearer ' + KEY);
      }),
    } as unknown as PartnersClientLike;
    const runtime = createVictorHugoPartnersRuntime({
      client,
      keyMasked: MASK,
      store: new MemoryPartnerCursorStore(),
      pollWait: 0,
    });
    await expect(runtime.pollOnce()).rejects.toThrow();
    const status = runtime.status();
    expect(status.lastError).toContain(MASK);
    expect(status.lastError).toContain('Bearer [masqué]');
    expect(JSON.stringify(status)).not.toContain(KEY);
  });

  it('masque la clé et Bearer dans les messages partenariats affichés', () => {
    const cleaned = scrubPartnerSecrets('cle ' + KEY + ' Authorization: Bearer ' + KEY);
    expect(cleaned).toContain(MASK);
    expect(cleaned).toContain('Bearer [masqué]');
    expect(cleaned).not.toContain(KEY);
  });
});
