/**
 * V2-83 - qualité réelle d'un premier lot de commandes historiques.
 * Helpers bornés et testables : préfixe, notice d'erreur, historique de sanctions.
 */
import { prisma } from '@nomite/database';
import type { EmbedSpec } from './commands';
import { attemptDiscordAction, clipActionText } from './action-feedback';

export const PREFIX_MAX_LENGTH = 3;
export const SANCTION_HISTORY_LIMIT = 15;

export type PrefixCheck =
  | { ok: true; value: string }
  | { ok: false; description: string };

/** Valide un préfixe de serveur : 1 à 3 caractères, sans espace ni saut de ligne. */
export function checkPrefixInput(raw: unknown): PrefixCheck {
  const value = typeof raw === 'string' ? raw.trim() : raw === null || raw === undefined ? '' : String(raw).trim();
  if (!value || value.length > PREFIX_MAX_LENGTH) {
    return { ok: false, description: 'Choisis un prefixe de 1 a 3 caracteres.' };
  }
  if (/\s/.test(value)) {
    return { ok: false, description: 'Le prefixe ne doit contenir ni espace ni retour a la ligne.' };
  }
  return { ok: true, value };
}

/** Notice bornée pour une validation ou une indisponibilité de stockage. */
export function boundedNotice(title: string, description: string, footer = 'n0mit GestionBot -Ext'): EmbedSpec {
  return {
    title: clipActionText(title || 'Information', 100),
    description: clipActionText(description, 900),
    footer: clipActionText(footer, 120),
  };
}

/** Erreur de stockage explicite, sans message brut ni secret. */
export function storageFailureEmbed(
  title = 'Operation indisponible',
  detail = 'La base de donnees n a pas repondu. Reessaie dans un instant.',
): EmbedSpec {
  return boundedNotice(title, detail);
}

/** Enregistre réellement le préfixe du serveur ; retourne un échec exploitable sans exception. */
export async function saveGuildPrefix(botId: string, guildId: string, rawPrefix: unknown): Promise<{ ok: boolean; error?: unknown }> {
  if (!botId || !guildId) return { ok: false, error: new Error('perimetre manquant') };
  const checked = checkPrefixInput(rawPrefix);
  if (!checked.ok) return { ok: false, error: new Error('prefixe invalide') };
  const attempt = await attemptDiscordAction(async () => {
    await prisma.guildConfig.upsert({
      where: { botId_guildId: { botId, guildId } },
      update: { prefix: checked.value, onboarded: true },
      create: { botId, guildId, prefix: checked.value, onboarded: true },
    });
  });
  return attempt.ok ? { ok: true } : { ok: false, error: attempt.error };
}

export interface SanctionHistoryRow {
  type?: unknown;
  reason?: unknown;
  createdAt?: unknown;
  caseNumber?: unknown;
}

export function formatSanctionDate(value: unknown): string {
  const date = value instanceof Date ? value : new Date(typeof value === 'string' || typeof value === 'number' ? value : '');
  return Number.isNaN(date.getTime()) ? 'date inconnue' : date.toLocaleDateString('fr-FR');
}

/** Construit un dossier borné à 15 lignes, avec total réel et textes tronqués proprement. */
export function buildSanctionHistoryEmbed(tag: string, rows: SanctionHistoryRow[], total: number): EmbedSpec {
  const safeTag = clipActionText(tag || 'membre', 80);
  const list = Array.isArray(rows) ? rows.slice(0, SANCTION_HISTORY_LIMIT) : [];
  const safeTotal = Number.isFinite(total) && total >= 0 ? Math.trunc(total) : list.length;
  const fields: Array<{ name: string; value: string; inline?: boolean }> = [
    { name: 'Total', value: String(safeTotal), inline: true },
  ];
  list.forEach((row) => {
    const caseNumber = typeof row.caseNumber === 'number' && row.caseNumber > 0 ? '#' + row.caseNumber : '#?';
    const type = clipActionText(row.type ?? 'sanction', 40);
    const date = formatSanctionDate(row.createdAt);
    const reason = row.reason ? '\n' + clipActionText(row.reason, 500) : '';
    fields.push({
      name: clipActionText('Cas ' + caseNumber, 120),
      value: clipActionText(type + ' · ' + date + reason, 900),
      inline: false,
    });
  });
  return {
    title: clipActionText('Historique de ' + safeTag, 100),
    description: safeTotal > 0 || list.length > 0 ? 'Sanctions enregistrees pour ce membre.' : 'Aucune sanction enregistree.',
    fields: fields.slice(0, SANCTION_HISTORY_LIMIT + 1),
    footer: '15 dernieres sanctions maximum',
  };
}
