import type { Client, Interaction } from 'discord.js';
import {
  resolveLoadOrder,
  type CommandDefinition,
  type Logger,
  type ModuleContext,
  type ModuleManifest,
} from '@nomite/core';
import type { SettingsStore } from './settings';
import { canActivateRpExtension, isPremiumPlan, isRpExtension } from './licence-admin';
import { resolveGroupedSlashCommand } from './slash-groups';
import { ModuleHealthMonitor } from './module-health';

const FAULT_LIMIT = 5;
const FAULT_WINDOW_MS = 60_000;

export interface ManagerOptions {
  /** Bot propriétaire de ce gestionnaire (réglages préfixés par l'id du bot). */
  botId?: string;
  /** Noms de commandes déjà pris ailleurs : un module ne peut pas les remplacer. */
  reserved?: (name: string) => boolean;
  /** Plan courant du bot : sert au quota des extensions RP sans Premium. */
  plan?: () => string;
}

export interface FaultReport {
  moduleId: string;
  error: unknown;
  disabled: boolean;
}

/**
 * Noyau des modules : enregistre, route les commandes et événements,
 * isole les erreurs (un module qui plante trop est coupé, le reste continue).
 */
export class ModuleManager {
  private modules = new Map<string, ModuleManifest>();
  private commands = new Map<string, { module: ModuleManifest; command: CommandDefinition }>();
  private faults = new Map<string, number[]>();
  private cut = new Set<string>();
  private readonly moduleHealth = new ModuleHealthMonitor();

  constructor(
    private client: Client,
    private store: SettingsStore,
    private logger: Logger,
    /** Phase 2 : branchement sur le manager pour envoyer l'alerte. */
    private onFault: (r: FaultReport) => void = () => {},
    private options: ManagerOptions = {},
  ) {}

  register(manifests: ModuleManifest[]) {
    const { order, rejected } = resolveLoadOrder(manifests);
    for (const r of rejected) this.logger.error('Module rejeté', r);

    for (const m of order) {
      this.modules.set(m.id, m);
      this.moduleHealth.track(m.id);
      for (const command of m.commands) {
        const name = command.data.name;
        if (this.options.reserved?.(name)) {
          // Doublon connu ping/ping : le bot fournit déjà la commande et ses alias (latence).
          if (!(m.id === 'ping' && name === 'ping')) {
            this.logger.warn('Commande de module ignorée (nom déjà utilisé par le bot)', { module: m.id, command: name });
          }
          continue;
        }
        if (this.commands.has(name)) {
          this.logger.error('Commande en conflit, ignorée', { module: m.id, command: name });
          continue;
        }
        this.commands.set(name, { module: m, command });
      }
      this.logger.info('Module chargé', { id: m.id, version: m.version });
      try {
        const pending = m.setup?.(this.context(m));
        if (pending instanceof Promise) pending.catch((err) => this.fault(m, err));
      } catch (err) {
        this.fault(m, err);
      }
    }
  }

  list() {
    return [...this.modules.values()].map((m) => ({ id: m.id, version: m.version, cut: this.cut.has(m.id) }));
  }

  /** Rapport de sante borne des modules, sans message d erreur brut ni secret. */
  healthReport(now: number = Date.now()) {
    return this.moduleHealth.snapshot(now, this.cut);
  }

  commandsJson() {
    return [...this.commands.values()].map((c) => c.command.data.toJSON());
  }

  private context(m: ModuleManifest): ModuleContext {
    return {
      client: this.client,
      logger: this.logger.child(m.id),
      moduleId: m.id,
      botId: this.options.botId ?? 'default',
      getSettings: (guildId) => this.store.getSettings(this.options.botId, guildId, m) as Promise<never>,
      setSettings: (guildId, patch) => this.store.setSettings(this.options.botId, guildId, m, patch),
    };
  }

  private fault(m: ModuleManifest, error: unknown) {
    const now = Date.now();
    const recent = (this.faults.get(m.id) ?? []).filter((t) => now - t < FAULT_WINDOW_MS);
    recent.push(now);
    this.faults.set(m.id, recent);
    this.moduleHealth.recordFault(m.id, now);

    const disabled = recent.length >= FAULT_LIMIT;
    if (disabled) this.cut.add(m.id);
    this.logger.error(disabled ? 'Module coupé après erreurs répétées' : 'Erreur de module', {
      module: m.id,
      error: error instanceof Error ? (error.stack ?? error.message) : String(error),
    });
    this.onFault({ moduleId: m.id, error, disabled });
  }

  private async premiumGate(guildId: string, m: ModuleManifest): Promise<boolean> {
    if (!m.premium || !isRpExtension(m.id)) return true;
    const plan = this.options.plan?.() ?? 'free';
    if (isPremiumPlan(plan)) return true;
    const active: string[] = [];
    for (const other of this.modules.values()) {
      if (other.id === m.id || !other.premium || !isRpExtension(other.id)) continue;
      if (await this.store.isEnabled(this.options.botId, guildId, other)) active.push(other.id);
    }
    return canActivateRpExtension(plan, active, m.id);
  }

  private async active(guildId: string | null, m: ModuleManifest): Promise<boolean> {
    if (this.cut.has(m.id)) return false;
    if (!guildId) return m.defaultEnabled;
    if (!(await this.store.isEnabled(this.options.botId, guildId, m))) return false;
    return this.premiumGate(guildId, m);
  }

  async handleInteraction(interaction: Interaction) {
    if (!interaction.isChatInputCommand()) return;
    const subcommand = interaction.options.getSubcommand(false);
    const resolved = subcommand ? resolveGroupedSlashCommand(interaction.commandName, subcommand) : null;
    const entry = this.commands.get(interaction.commandName) ?? (resolved ? this.commands.get(resolved) : undefined);
    if (!entry) return;

    const startedAt = Date.now();
    try {
      if (!(await this.active(interaction.guildId, entry.module))) {
        await interaction.reply({ content: 'Ce module est désactivé sur ce serveur, ou réservé à Premium (quota extensions RP).', ephemeral: true });
        return;
      }
      await entry.command.execute(interaction, this.context(entry.module));
      this.moduleHealth.recordExecution(entry.module.id, Date.now() - startedAt);
    } catch (err) {
      this.moduleHealth.recordExecution(entry.module.id, Date.now() - startedAt);
      this.fault(entry.module, err);
      const msg = { content: 'Une erreur est survenue dans ce module.', ephemeral: true };
      if (interaction.deferred || interaction.replied) await interaction.followUp(msg).catch(() => {});
      else await interaction.reply(msg).catch(() => {});
    }
  }

  /** Un seul écouteur discord.js par événement, qui redistribue aux modules actifs. */
  bindEvents() {
    const names = new Set<string>();
    for (const m of this.modules.values()) for (const e of m.events) names.add(e.event);

    for (const name of names) {
      this.client.on(name as never, async (...args: unknown[]) => {
        const first = args[0] as { guildId?: string; guild?: { id: string } } | undefined;
        const guildId = first?.guildId ?? first?.guild?.id ?? null;

        for (const m of this.modules.values()) {
          for (const e of m.events.filter((x) => x.event === name)) {
            const startedAt = Date.now();
            try {
              if (!(await this.active(guildId, m))) continue;
              await (e.execute as (...a: unknown[]) => unknown)(this.context(m), ...args);
              this.moduleHealth.recordExecution(m.id, Date.now() - startedAt);
            } catch (err) {
              this.moduleHealth.recordExecution(m.id, Date.now() - startedAt);
              this.fault(m, err);
            }
          }
        }
      });
    }
  }
}
