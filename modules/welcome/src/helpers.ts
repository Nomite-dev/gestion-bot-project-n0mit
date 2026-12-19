export interface WelcomeSettings {
  channelId?: string | null;
  message: string;
  color: number;
  enabled: boolean;
}

export const DEFAULT_WELCOME_MESSAGE = 'Bienvenue {user} sur **{server}** ! Nous sommes {count} membres.';

export function normalizeWelcomeMessage(raw: string | null | undefined): { ok: true; value: string } | { ok: false; message: string } {
  const value = String(raw ?? '').trim().replace(/\r\n/g, '\n');
  if (!value) return { ok: false, message: 'Le message d’accueil ne peut pas être vide.' };
  if (value.length > 1500) return { ok: false, message: 'Le message d’accueil ne peut pas dépasser 1500 caractères.' };
  return { ok: true, value };
}

export function renderWelcomeMessage(template: string, input: { userId: string; username: string; guildName: string; memberCount: number }): string {
  return String(template || DEFAULT_WELCOME_MESSAGE)
    .split('{user}').join('<@' + input.userId + '>')
    .split('{username}').join(input.username)
    .split('{server}').join(input.guildName)
    .split('{count}').join(String(input.memberCount));
}

export function parseHexColor(raw: string | null | undefined): number | null {
  const value = String(raw ?? '').trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(value)) return null;
  return Number.parseInt(value, 16);
}

export function welcomeStatusLabel(enabled: boolean): string {
  return enabled ? 'activé' : 'désactivé';
}
