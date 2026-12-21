import { RETENTION_POLICY_DAYS, retentionCutoff } from './data-retention';

export interface GdprScope {
  botId: string;
  guildId: string;
  userId: string;
}

export interface GuildScope {
  botId: string;
  guildId: string;
}

type Row = Record<string, any>;
type Delegate = {
  findMany?: (args?: any) => Promise<Row[]>;
  findUnique?: (args?: any) => Promise<Row | null>;
  deleteMany?: (args?: any) => Promise<{ count: number }>;
  updateMany?: (args?: any) => Promise<{ count: number }>;
  update?: (args?: any) => Promise<Row>;
};

export type GdprStore = Record<string, Delegate | undefined>;

const ANON = 'membre-supprime';

/** Valide et normalise une demande RGPD (identifiants Discord numeriques). */
export function parseGdprScope(input: unknown): GdprScope | null {
  if (!input || typeof input !== 'object') return null;
  const o = input as Record<string, unknown>;
  const botId = typeof o.botId === 'string' ? o.botId.trim() : '';
  const guildId = typeof o.guildId === 'string' ? o.guildId.trim() : '';
  const userId = typeof o.userId === 'string' ? o.userId.trim() : '';
  if (!botId || botId.length > 128) return null;
  if (!/^[0-9]{15,25}$/.test(guildId) || !/^[0-9]{15,25}$/.test(userId)) return null;
  return { botId, guildId, userId };
}

function asArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
}

function asVotes(value: unknown): Record<string, number> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return { ...(value as Record<string, number>) };
}

async function rows(store: GdprStore, table: string, args?: any): Promise<Row[]> {
  const fn = store[table]?.findMany;
  if (!fn) return [];
  return (await fn(args)) ?? [];
}
async function deleteRows(store: GdprStore, table: string, args: any): Promise<number> {
  const fn = store[table]?.deleteMany;
  if (!fn) return 0;
  return (await fn(args))?.count ?? 0;
}
async function updateRows(store: GdprStore, table: string, args: any): Promise<number> {
  const fn = store[table]?.updateMany;
  if (!fn) return 0;
  return (await fn(args))?.count ?? 0;
}
async function updateRow(store: GdprStore, table: string, args: any): Promise<void> {
  const fn = store[table]?.update;
  if (fn) await fn(args);
}

/** Export structure et lisible des donnees d un membre dans un serveur et un bot. */
export async function exportMemberData(store: GdprStore, scope: GdprScope, now: number = Date.now()) {
  const where = { botId: scope.botId, guildId: scope.guildId, userId: scope.userId };
  const sanctions = await rows(store, 'sanction', { where });
  const sanctionIds = sanctions.map((r) => String(r.id ?? '')).filter(Boolean);
  const sanctionNotes = await rows(store, 'sanctionNote', {
    where: sanctionIds.length
      ? { OR: [{ authorId: scope.userId }, { sanctionId: { in: sanctionIds } }] }
      : { authorId: scope.userId },
  });
  const sanctionAppeals = await rows(store, 'sanctionAppeal', {
    where: {
      botId: scope.botId,
      guildId: scope.guildId,
      OR: [
        { userId: scope.userId },
        { reviewerId: scope.userId },
        ...(sanctionIds.length ? [{ sanctionId: { in: sanctionIds } }] : []),
      ],
    },
  });
  const tickets = await rows(store, 'ticket', { where });
  const ticketIds = tickets.map((r) => String(r.id ?? '')).filter(Boolean);
  const ticketEvents = await rows(store, 'ticketEvent', {
    where: ticketIds.length
      ? { OR: [{ ticketId: { in: ticketIds } }, { actorId: scope.userId }] }
      : { actorId: scope.userId },
  });
  const ticketTranscripts = ticketIds.length
    ? await rows(store, 'ticketTranscript', { where: { ticketId: { in: ticketIds } } })
    : [];
  const incidents = await rows(store, 'antiRaidIncident', { where: { botId: scope.botId, guildId: scope.guildId } });
  const incidentIds = incidents.map((r) => String(r.id ?? '')).filter(Boolean);
  const antiRaidActions = incidentIds.length
    ? await rows(store, 'antiRaidAction', { where: { incidentId: { in: incidentIds }, targetId: scope.userId } })
    : [];
  const xpGrants = await rows(store, 'xpGrant', { where });
  const levelRewards = await rows(store, 'levelReward', { where });
  const levels = await rows(store, 'level', { where });
  const inventory = await rows(store, 'economyInventoryItem', { where });
  const accounts = await rows(store, 'economyAccount', {
    where: { botId: scope.botId, guildId: scope.guildId, ownerId: scope.userId },
  });
  const accountIds = accounts.map((r) => String(r.id ?? '')).filter(Boolean);
  const ledgerEntries = accountIds.length
    ? await rows(store, 'economyLedgerEntry', { where: { accountId: { in: accountIds } } })
    : [];
  const transactions = await rows(store, 'economyTransaction', {
    where: { botId: scope.botId, guildId: scope.guildId, actorId: scope.userId },
  });
  const giveaways = (await rows(store, 'giveaway', { where: { botId: scope.botId, guildId: scope.guildId } }))
    .filter((r) => r.hostId === scope.userId || asArray(r.entries).includes(scope.userId) || asArray(r.winnerIds).includes(scope.userId));
  const polls = (await rows(store, 'pollRecord', { where: { botId: scope.botId, guildId: scope.guildId } }))
    .filter((r) => r.authorId === scope.userId || Object.prototype.hasOwnProperty.call(asVotes(r.votes) ?? {}, scope.userId));
  const suggestions = await rows(store, 'suggestion', {
    where: { botId: scope.botId, guildId: scope.guildId, OR: [{ authorId: scope.userId }, { moderatorId: scope.userId }] },
  });
  const tags = await rows(store, 'tag', { where: { botId: scope.botId, guildId: scope.guildId, authorId: scope.userId } });
  const automationDefinitions = await rows(store, 'automationDefinitionRecord', {
    where: { botId: scope.botId, guildId: scope.guildId, createdBy: scope.userId },
  });
  const auditLogs = await rows(store, 'auditLog', { where: { actorId: scope.userId }, take: 1000 });
  const arrivalVerifications = await rows(store, 'arrivalVerification', { where });

  const data = {
    sanctions, sanctionNotes, sanctionAppeals, tickets, ticketEvents, ticketTranscripts, antiRaidActions,
    xpGrants, levelRewards, levels, inventory, accounts, ledgerEntries, transactions,
    giveaways, polls, suggestions, tags, automationDefinitions, auditLogs, arrivalVerifications,
  };
  const counts = Object.fromEntries(Object.entries(data).map(([key, value]) => [key, value.length]));
  return { generatedAt: new Date(now).toISOString(), scope, counts, data };
}

/** Supprime les donnees individuelles et anonymise les references residuelles. */
export async function deleteMemberData(store: GdprStore, scope: GdprScope, now: number = Date.now()) {
  const where = { botId: scope.botId, guildId: scope.guildId, userId: scope.userId };
  const counts: Record<string, number> = {};

  const sanctions = await rows(store, 'sanction', { where, select: { id: true } });
  const sanctionIds = sanctions.map((r) => String(r.id ?? '')).filter(Boolean);
  counts.sanctionNotesDeleted = await deleteRows(store, 'sanctionNote', {
    where: sanctionIds.length ? { OR: [{ authorId: scope.userId }, { sanctionId: { in: sanctionIds } }] } : { authorId: scope.userId },
  });
  counts.sanctionAppealsDeleted = await deleteRows(store, 'sanctionAppeal', {
    where: {
      botId: scope.botId,
      guildId: scope.guildId,
      OR: [
        { userId: scope.userId },
        ...(sanctionIds.length ? [{ sanctionId: { in: sanctionIds } }] : []),
      ],
    },
  });
  counts.sanctionAppealsAnonymized = await updateRows(store, 'sanctionAppeal', {
    where: { botId: scope.botId, guildId: scope.guildId, reviewerId: scope.userId },
    data: { reviewerId: null },
  });
  counts.sanctionsDeleted = await deleteRows(store, 'sanction', { where });
  counts.sanctionsAnonymized = await updateRows(store, 'sanction', {
    where: { botId: scope.botId, guildId: scope.guildId, moderatorId: scope.userId },
    data: { moderatorId: ANON },
  });

  const tickets = await rows(store, 'ticket', { where, select: { id: true } });
  const ticketIds = tickets.map((r) => String(r.id ?? '')).filter(Boolean);
  counts.ticketTranscriptsDeleted = ticketIds.length
    ? await deleteRows(store, 'ticketTranscript', { where: { ticketId: { in: ticketIds } } })
    : 0;
  counts.ticketEventsDeleted = ticketIds.length
    ? await deleteRows(store, 'ticketEvent', { where: { ticketId: { in: ticketIds } } })
    : 0;
  counts.ticketsDeleted = await deleteRows(store, 'ticket', { where });
  counts.ticketEventsAnonymized = await updateRows(store, 'ticketEvent', {
    where: { actorId: scope.userId }, data: { actorId: null },
  });
  counts.ticketsClaimedAnonymized = await updateRows(store, 'ticket', {
    where: { botId: scope.botId, guildId: scope.guildId, claimedById: scope.userId },
    data: { claimedById: null },
  });

  const incidents = await rows(store, 'antiRaidIncident', {
    where: { botId: scope.botId, guildId: scope.guildId }, select: { id: true },
  });
  const incidentIds = incidents.map((r) => String(r.id ?? '')).filter(Boolean);
  counts.antiRaidActionsAnonymized = incidentIds.length
    ? await updateRows(store, 'antiRaidAction', {
        where: { incidentId: { in: incidentIds }, targetId: scope.userId }, data: { targetId: null },
      })
    : 0;

  counts.xpGrantsDeleted = await deleteRows(store, 'xpGrant', { where });
  counts.levelRewardsDeleted = await deleteRows(store, 'levelReward', { where });
  counts.levelsDeleted = await deleteRows(store, 'level', { where });
  counts.inventoryDeleted = await deleteRows(store, 'economyInventoryItem', { where });

  const accounts = await rows(store, 'economyAccount', {
    where: { botId: scope.botId, guildId: scope.guildId, ownerId: scope.userId },
  });
  for (const account of accounts) {
    const id = String(account.id ?? '');
    if (!id) continue;
    await updateRow(store, 'economyAccount', { where: { id }, data: { ownerId: 'supprime:' + id } });
  }
  counts.economyAccountsAnonymized = accounts.length;
  counts.economyTransactionsAnonymized = await updateRows(store, 'economyTransaction', {
    where: { botId: scope.botId, guildId: scope.guildId, actorId: scope.userId }, data: { actorId: null },
  });

  let giveawaysUpdated = 0;
  for (const row of await rows(store, 'giveaway', { where: { botId: scope.botId, guildId: scope.guildId } })) {
    const entries = asArray(row.entries);
    const winners = asArray(row.winnerIds);
    const touched = row.hostId === scope.userId || entries.includes(scope.userId) || winners.includes(scope.userId);
    if (!touched) continue;
    await updateRow(store, 'giveaway', {
      where: { id: row.id },
      data: {
        hostId: row.hostId === scope.userId ? ANON : row.hostId,
        entries: entries.filter((id) => id !== scope.userId),
        winnerIds: winners.filter((id) => id !== scope.userId),
      },
    });
    giveawaysUpdated += 1;
  }
  counts.giveawaysAnonymized = giveawaysUpdated;

  let pollsUpdated = 0;
  for (const row of await rows(store, 'pollRecord', { where: { botId: scope.botId, guildId: scope.guildId } })) {
    const votes = asVotes(row.votes);
    const voted = Boolean(votes && Object.prototype.hasOwnProperty.call(votes, scope.userId));
    if (row.authorId !== scope.userId && !voted) continue;
    const data: Record<string, unknown> = {};
    if (row.authorId === scope.userId) data.authorId = ANON;
    if (voted && votes) {
      delete votes[scope.userId];
      data.votes = votes;
    }
    await updateRow(store, 'pollRecord', { where: { id: row.id }, data });
    pollsUpdated += 1;
  }
  counts.pollsAnonymized = pollsUpdated;

  counts.suggestionsDeleted = await deleteRows(store, 'suggestion', {
    where: { botId: scope.botId, guildId: scope.guildId, authorId: scope.userId },
  });
  counts.suggestionsAnonymized = await updateRows(store, 'suggestion', {
    where: { botId: scope.botId, guildId: scope.guildId, moderatorId: scope.userId }, data: { moderatorId: null },
  });
  counts.tagsDeleted = await deleteRows(store, 'tag', {
    where: { botId: scope.botId, guildId: scope.guildId, authorId: scope.userId },
  });
  counts.automationDefinitionsAnonymized = await updateRows(store, 'automationDefinitionRecord', {
    where: { botId: scope.botId, guildId: scope.guildId, createdBy: scope.userId }, data: { createdBy: null },
  });
  counts.auditLogsAnonymized = await updateRows(store, 'auditLog', {
    where: { actorId: scope.userId }, data: { actorId: ANON },
  });
  counts.arrivalVerificationsDeleted = await deleteRows(store, 'arrivalVerification', { where });

  return { completedAt: new Date(now).toISOString(), scope, anonymizedLabel: ANON, counts };
}

/** Purge complete des donnees d un serveur quand le bot quitte ou supprime le serveur. */
export async function purgeGuildData(store: GdprStore, scope: GuildScope, now: number = Date.now()) {
  const where = { botId: scope.botId, guildId: scope.guildId };
  const counts: Record<string, number> = {
    ticketTranscriptsDeleted: await deleteRows(store, 'ticketTranscript', { where }),
    ticketEventsDeleted: await deleteRows(store, 'ticketEvent', { where: { ticket: { botId: scope.botId, guildId: scope.guildId } } }),
    ticketsDeleted: await deleteRows(store, 'ticket', { where }),
    ticketFormsDeleted: await deleteRows(store, 'ticketForm', { where }),
    sanctionNotesDeleted: await deleteRows(store, 'sanctionNote', { where: { sanction: { botId: scope.botId, guildId: scope.guildId } } }),
    sanctionAppealsDeleted: await deleteRows(store, 'sanctionAppeal', { where }),
    sanctionsDeleted: await deleteRows(store, 'sanction', { where }),
    guildCaseCountersDeleted: await deleteRows(store, 'guildCaseCounter', { where }),
    antiRaidActionsDeleted: await deleteRows(store, 'antiRaidAction', { where: { incident: { botId: scope.botId, guildId: scope.guildId } } }),
    antiRaidIncidentsDeleted: await deleteRows(store, 'antiRaidIncident', { where }),
    xpGrantsDeleted: await deleteRows(store, 'xpGrant', { where }),
    levelRewardsDeleted: await deleteRows(store, 'levelReward', { where }),
    levelsDeleted: await deleteRows(store, 'level', { where }),
    giveawaysDeleted: await deleteRows(store, 'giveaway', { where }),
    pollsDeleted: await deleteRows(store, 'pollRecord', { where }),
    reactionRolesDeleted: await deleteRows(store, 'reactionRole', { where }),
    suggestionsDeleted: await deleteRows(store, 'suggestion', { where }),
    tagsDeleted: await deleteRows(store, 'tag', { where }),
    economyLedgerEntriesDeleted: await deleteRows(store, 'economyLedgerEntry', { where: { transaction: { botId: scope.botId, guildId: scope.guildId } } }),
    economyTransactionsDeleted: await deleteRows(store, 'economyTransaction', { where }),
    economyAccountsDeleted: await deleteRows(store, 'economyAccount', { where }),
    economyShopItemsDeleted: await deleteRows(store, 'economyShopItem', { where }),
    economyInventoryItemsDeleted: await deleteRows(store, 'economyInventoryItem', { where }),
    automationDefinitionsDeleted: await deleteRows(store, 'automationDefinitionRecord', { where }),
    arrivalVerificationsDeleted: await deleteRows(store, 'arrivalVerification', { where }),
    guildExtensionStatesDeleted: await deleteRows(store, 'guildExtensionState', { where }),
    guildConfigsDeleted: await deleteRows(store, 'guildConfig', { where }),
    guildSettingsDeleted: await deleteRows(store, 'guildSettings', { where: { guildId: scope.guildId } }),
    moduleSettingsDeleted: await deleteRows(store, 'moduleSettings', { where: { guildId: scope.guildId } }),
    onboardingNoticesDeleted: await deleteRows(store, 'onboardingNotice', { where: { guildId: scope.guildId } }),
  };
  return { completedAt: new Date(now).toISOString(), scope, counts };
}

/** Balayage de retention planifie : supprime les lignes depassees selon la politique par defaut. */
export async function runRetentionSweep(store: GdprStore, now: number = Date.now()) {
  const cut = (days: number) => retentionCutoff(days, now);
  const counts: Record<string, number> = {
    botEvents: await deleteRows(store, 'botEvent', { where: { createdAt: { lt: cut(RETENTION_POLICY_DAYS.botEvents) } } }),
    automationActionReceipts: await deleteRows(store, 'automationActionReceipt', { where: { createdAt: { lt: cut(RETENTION_POLICY_DAYS.automationActionReceipts) } } }),
    xpGrants: await deleteRows(store, 'xpGrant', { where: { createdAt: { lt: cut(RETENTION_POLICY_DAYS.xpGrants) } } }),
    antiRaidIncidents: await deleteRows(store, 'antiRaidIncident', { where: { resolvedAt: { lt: cut(RETENTION_POLICY_DAYS.antiRaidIncidents) } } }),
    auditLogs: await deleteRows(store, 'auditLog', { where: { createdAt: { lt: cut(RETENTION_POLICY_DAYS.auditLogs) } } }),
    giveaways: await deleteRows(store, 'giveaway', { where: { status: { in: ['ended', 'cancelled'] }, updatedAt: { lt: cut(RETENTION_POLICY_DAYS.giveaways) } } }),
    polls: await deleteRows(store, 'pollRecord', { where: { status: { in: ['ended', 'cancelled'] }, updatedAt: { lt: cut(RETENTION_POLICY_DAYS.polls) } } }),
    ticketEvents: await deleteRows(store, 'ticketEvent', { where: { createdAt: { lt: cut(RETENTION_POLICY_DAYS.ticketEvents) } } }),
    ticketTranscripts: await deleteRows(store, 'ticketTranscript', { where: { expiresAt: { lt: new Date(now) } } }),
    economyTransactions: await deleteRows(store, 'economyTransaction', { where: { createdAt: { lt: cut(RETENTION_POLICY_DAYS.economyTransactions) } } }),
    sanctions: await deleteRows(store, 'sanction', { where: { createdAt: { lt: cut(RETENTION_POLICY_DAYS.sanctions) } } }),
    arrivalVerifications: await deleteRows(store, 'arrivalVerification', { where: { status: { in: ['VERIFIED', 'EXPIRED', 'KICKED'] }, updatedAt: { lt: cut(RETENTION_POLICY_DAYS.arrivalVerifications) } } }),
  };
  return { ranAt: new Date(now).toISOString(), counts };
}
