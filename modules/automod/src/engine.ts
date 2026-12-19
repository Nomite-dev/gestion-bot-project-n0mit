/** Règles d'automodération : fonctions pures, sans dépendance Discord, donc testables telles quelles. */

export interface AutomodRules {
  blockInvites: boolean;
  blockLinks: boolean;
  bannedWords: string[];
  maxMentions: number;
  maxCapsPercent: number;
  capsMinLength: number;
}

export type RuleId = 'invitation' | 'lien' | 'mot' | 'mentions' | 'majuscules' | 'repetition';

export interface Violation {
  rule: RuleId;
  reason: string;
}

const INVITE = /(?:discord(?:app)?\.com\/invite|discord\.gg|discord\.me|discord\.io|dsc\.gg)\/[a-z0-9-]+/i;
const LINK = /(?:https?:\/\/|www\.)[^\s]+/i;

/** Minuscules sans accents : « Arnaque » et « àrnàqué » se comparent de la même façon. */
export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/** Pourcentage de lettres en majuscules (0 si le message n'a aucune lettre). */
export function capsRatio(text: string): number {
  const letters = text.match(/\p{L}/gu) ?? [];
  if (!letters.length) return 0;
  const upper = letters.filter((c) => c !== c.toLowerCase() && c === c.toUpperCase()).length;
  return Math.round((upper / letters.length) * 100);
}

/** Renvoie la première règle violée par un message, ou null si tout va bien. */
export function checkMessage(content: string, mentions: number, rules: AutomodRules): Violation | null {
  const text = content.trim();
  if (!text) return null;

  if (rules.blockInvites && INVITE.test(text)) return { rule: 'invitation', reason: 'invitation Discord' };
  if (rules.blockLinks && LINK.test(text)) return { rule: 'lien', reason: 'lien externe' };

  if (rules.bannedWords.length) {
    const flat = normalize(text);
    for (const word of rules.bannedWords) {
      const needle = normalize(word).trim();
      if (needle && flat.includes(needle)) return { rule: 'mot', reason: 'mot interdit « ' + word + ' »' };
    }
  }

  if (rules.maxMentions > 0 && mentions >= rules.maxMentions) {
    return { rule: 'mentions', reason: mentions + ' mentions dans un seul message' };
  }

  const letters = (text.match(/\p{L}/gu) ?? []).length;
  if (rules.maxCapsPercent < 100 && letters >= rules.capsMinLength) {
    const ratio = capsRatio(text);
    if (ratio >= rules.maxCapsPercent) return { rule: 'majuscules', reason: ratio + ' % de majuscules' };
  }

  return null;
}

/** Repère les messages identiques répétés en rafale par un même membre. */
export class RepeatTracker {
  private hits = new Map<string, { text: string; times: number[] }>();

  constructor(private windowMs: number) {}

  /** Enregistre le message et renvoie combien de fois le même texte apparaît dans la fenêtre. */
  hit(key: string, text: string, now = Date.now()): number {
    const flat = normalize(text).replace(/\s+/g, ' ').trim();
    const current = this.hits.get(key);
    const times = (current && current.text === flat ? current.times : []).filter((t) => now - t < this.windowMs);
    times.push(now);
    this.hits.set(key, { text: flat, times });
    return times.length;
  }

  reset(key: string) {
    this.hits.delete(key);
  }

  prune(now = Date.now()) {
    for (const [key, v] of this.hits) {
      const keep = v.times.filter((t) => now - t < this.windowMs);
      if (keep.length) this.hits.set(key, { text: v.text, times: keep });
      else this.hits.delete(key);
    }
  }
}
