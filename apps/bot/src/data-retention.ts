/** Politique de retention par defaut (jours). Sert au balayage planifie et aux pages legales. */
export const RETENTION_POLICY_DAYS = {
  botEvents: 30,
  automationActionReceipts: 30,
  xpGrants: 90,
  antiRaidIncidents: 90,
  auditLogs: 180,
  giveaways: 180,
  polls: 180,
  ticketEvents: 365,
  ticketTranscripts: 30,
  economyTransactions: 365,
  sanctions: 365,
  arrivalVerifications: 90,
} as const;

export type RetentionKey = keyof typeof RETENTION_POLICY_DAYS;
/** Liste stable des categories couvertes par le balayage de retention planifie. */
export const RETENTION_POLICY_KEYS = Object.keys(RETENTION_POLICY_DAYS) as RetentionKey[];

/** Intervalle du balayage planifie en production : toutes les 6 heures. */
export const RETENTION_INTERVAL_MS = 6 * 60 * 60 * 1000;

export function retentionCutoff(days: number, now: number = Date.now()): Date {
  return new Date(now - Math.max(0, days) * 24 * 60 * 60 * 1000);
}

export const RETENTION_LABELS: Record<RetentionKey, string> = {
  botEvents: 'Journal du tableau de bord',
  automationActionReceipts: 'Recus d actions automatisees',
  xpGrants: 'Gains XP detailles',
  antiRaidIncidents: 'Incidents anti-raid resolus',
  auditLogs: 'Journal d audit',
  giveaways: 'Tirages termines ou annules',
  polls: 'Sondages termines ou annules',
  ticketEvents: 'Evenements de tickets',
  ticketTranscripts: 'Transcripts de tickets',
  economyTransactions: 'Transactions economiques',
  sanctions: 'Sanctions archivees',
  arrivalVerifications: 'Verifications a l arrivee terminees',
};
