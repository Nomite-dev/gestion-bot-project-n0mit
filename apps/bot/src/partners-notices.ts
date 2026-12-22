import { BoundedCache } from './cache-policy';

export interface PartnerNoticeGuardOptions {
  windowMs?: number;
  now?: () => number;
  maxEntries?: number;
  name?: string;
  register?: boolean;
}

/** Déduplique les messages éphémères identiques (ex. cooldown 429) pour un même membre. */
export class PartnerNoticeGuard {
  private readonly seen: BoundedCache<{ signature: string; at: number }>;
  private readonly windowMs: number;
  private readonly now: () => number;

  constructor(options: PartnerNoticeGuardOptions = {}) {
    this.windowMs = Math.max(500, Math.floor(options.windowMs ?? 5000));
    this.now = options.now ?? (() => Date.now());
    this.seen = new BoundedCache<{ signature: string; at: number }>({
      name: options.name ?? 'partners.notices',
      ttlMs: this.windowMs,
      maxEntries: options.maxEntries ?? 500,
      now: this.now,
      register: options.register,
    });
  }

  shouldSend(scope: string, content: string): boolean {
    const cleanScope = String(scope ?? '').trim();
    if (!cleanScope) return true;
    const signature = String(content ?? '').replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();
    const at = this.now();
    const prior = this.seen.get(cleanScope, at);
    if (prior && prior.signature === signature && at - prior.at < this.windowMs) return false;
    this.seen.set(cleanScope, { signature, at }, at);
    return true;
  }

  clear(): void {
    this.seen.clear();
  }
}

export const partnerNoticeGuard = new PartnerNoticeGuard();

interface PartnerNoticeInteractionLike {
  id?: string;
  guildId?: string | null;
  user?: { id?: string } | null;
  replied?: boolean;
  deferred?: boolean;
  reply?: (payload: { content: string; ephemeral: boolean }) => Promise<unknown>;
  followUp?: (payload: { content: string; ephemeral: boolean }) => Promise<unknown>;
  deferUpdate?: () => Promise<unknown>;
  deferReply?: (payload?: { ephemeral?: boolean }) => Promise<unknown>;
  deleteReply?: () => Promise<unknown>;
}

export interface ReplyPartnerNoticeOptions {
  guard?: PartnerNoticeGuard;
  scope?: string;
}

/** Envoie un éphémère une seule fois par membre et par erreur, sans doublon sur double clic. */
export async function replyPartnerNoticeOnce(
  interaction: unknown,
  content: string,
  options: ReplyPartnerNoticeOptions = {},
): Promise<boolean> {
  const live = interaction as PartnerNoticeInteractionLike | null;
  if (!live) return false;
  const guard = options.guard ?? partnerNoticeGuard;
  const computedScope = [String(live.guildId ?? ''), String(live.user?.id ?? '')].filter(Boolean).join(':');
  const scope = options.scope ?? (computedScope || String(live.id ?? ''));
  const send = guard.shouldSend(scope, content);
  if (!send) {
    if (!live.replied && !live.deferred) {
      if (typeof live.deferUpdate === 'function') {
        await live.deferUpdate().catch(() => undefined);
      } else if (typeof live.deferReply === 'function') {
        await live.deferReply({ ephemeral: true }).catch(() => undefined);
        if (typeof live.deleteReply === 'function') await live.deleteReply().catch(() => undefined);
      }
    }
    return false;
  }
  const payload = { content, ephemeral: true };
  if (live.replied || live.deferred) {
    if (typeof live.followUp === 'function') await live.followUp(payload).catch(() => undefined);
  } else if (typeof live.reply === 'function') {
    await live.reply(payload).catch(() => undefined);
  }
  return true;
}
