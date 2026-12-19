import { describe, expect, it, vi } from 'vitest';
import { fetchManagerHealth, managerHeaders, managerUrl, parseManagerHealth } from './manager-client';

describe('web — client manager', () => {
  it('construit URL et en-têtes sans doubler les slashs', () => {
    expect(managerUrl('https://nomite-bot.example///', '/health')).toBe('https://nomite-bot.example/health');
    expect(managerHeaders('sk-test', 'trace-1')).toEqual({ accept: 'application/json', authorization: 'Bearer sk-test', 'x-request-id': 'trace-1' });
    expect(managerHeaders()).toEqual({ accept: 'application/json' });
  });
  it('valide la réponse health du manager', () => {
    const ok = parseManagerHealth(200, { connected: true, guilds: 2, pingMs: 85 });
    expect(ok.ok).toBe(true);
    expect(ok.state).toBe('ok');
    expect(parseManagerHealth(502, {}).state).toBe('unreachable');
    expect(parseManagerHealth(200, { nope: true }).state).toBe('invalid');
  });
  it('interroge le manager avec fetch injecté et gère la panne', async () => {
    const fake = vi.fn(async () => new Response(JSON.stringify({ connected: true, guilds: 2, pingMs: 50 }), { status: 200 }));
    const out = await fetchManagerHealth('https://m.example', 'key', fake as unknown as typeof fetch);
    expect(fake).toHaveBeenCalledWith('https://m.example/health', expect.objectContaining({ method: 'GET' }));
    expect(out.ok).toBe(true);
    const down = await fetchManagerHealth('https://m.example', undefined, (async () => { throw new Error('timeout'); }) as unknown as typeof fetch);
    expect(down.ok).toBe(false);
    expect(down.error).toContain('timeout');
  });
});
