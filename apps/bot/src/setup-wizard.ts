/** Assistant de configuration guidé : étapes, progression réelle et actions ciblées. */
import type { ActionRowBuilder } from 'discord.js';
import type { ConfigState } from './config-ui';
import { setupChecks } from './config-ui';
import { buttonRows, createPanelCard, panelPayload, type PanelPayload } from './panel-kit';

export type SetupStepId = 'apercu' | 'accueil' | 'journal' | 'moderation' | 'tickets';

export interface SetupStepInfo {
  id: SetupStepId;
  label: string;
  done: boolean;
  action: string;
}

const STEPS: Array<{ id: SetupStepId; label: string; rubrique: string; action: string }> = [
  { id: 'apercu', label: 'Vue d’ensemble', rubrique: 'apercu', action: 'Vérifie les points obligatoires : préfixe et salon d’accueil.' },
  { id: 'accueil', label: 'Accueil & autorole', rubrique: 'accueil', action: 'Choisis le salon d’accueil, le texte de bienvenue et le rôle automatique.' },
  { id: 'journal', label: 'Journal & logs', rubrique: 'logs', action: 'Choisis le salon de journal puis active les catégories à tracer.' },
  { id: 'moderation', label: 'Modération & automod', rubrique: 'automod', action: 'Active l’automod et ajuste les seuils de modération.' },
  { id: 'tickets', label: 'Tickets', rubrique: 'tickets', action: 'Définis la catégorie des tickets et publie le panneau d’ouverture.' },
];

export function setupSteps(state: ConfigState): SetupStepInfo[] {
  const checks = setupChecks(state);
  const byId = new Map(checks.map((c) => [c.text.split(' : ')[0] ?? c.text, c.ok]));
  const done: Record<SetupStepId, boolean> = {
    apercu: Boolean(state.prefix) && Boolean(state.welcomeChannelId),
    accueil: Boolean(state.welcomeChannelId) && Boolean(state.autoRoleId),
    journal: Boolean(state.logChannelId),
    moderation: Boolean(state.automod) || Object.values(state.automodRules).some((v) => (Array.isArray(v) ? v.length > 0 : Boolean(v))),
    tickets: Boolean(state.ticketCategoryId),
  };
  void byId;
  return STEPS.map((step) => ({ id: step.id, label: step.label, done: done[step.id], action: step.action }));
}

export function buildSetupWizard(state: ConfigState, active: string = 'apercu'): PanelPayload {
  const steps = setupSteps(state);
  const selected = steps.find((s) => s.id === active) ?? steps[0]!;
  const completed = steps.filter((s) => s.done).length;
  const checklist = steps.map((s, i) => String(i + 1) + '. ' + (s.done ? '✅' : '⬜') + ' **' + s.label + '**').join('\n');
  const fields = [
    { name: 'Progression', value: String(completed) + ' / ' + String(steps.length) + ' étapes complètes', inline: true },
    { name: 'Étape affichée', value: selected.label, inline: true },
    { name: 'Ce qu’il faut faire', value: selected.action },
    { name: 'Préfixe actuel', value: '\u0060' + (state.prefix || '!') + '\u0060', inline: true },
  ];
  const card = createPanelCard({
    title: 'Assistant de configuration',
    description: 'Suis les étapes ci-dessous. Chaque bouton ouvre la rubrique concernée pour agir immédiatement.\n\n' + checklist,
    fields,
    footer: 'Nomite · configuration guidée — étape ' + selected.id,
    domain: 'administration',
  });
  const components: Array<ActionRowBuilder<any>> = [
    ...buttonRows([
      { id: 'setup:step:apercu', label: 'Vue d’ensemble', style: selected.id === 'apercu' ? 'primary' : 'secondary' },
      { id: 'setup:step:accueil', label: 'Accueil', style: selected.id === 'accueil' ? 'primary' : 'secondary' },
      { id: 'setup:step:journal', label: 'Journal', style: selected.id === 'journal' ? 'primary' : 'secondary' },
      { id: 'setup:step:moderation', label: 'Modération', style: selected.id === 'moderation' ? 'primary' : 'secondary' },
      { id: 'setup:step:tickets', label: 'Tickets', style: selected.id === 'tickets' ? 'primary' : 'secondary' },
    ], 5),
    ...buttonRows([
      { id: 'setup:refresh', label: 'Actualiser la progression', style: 'success' },
      { id: 'setup:open:config', label: 'Ouvrir la configuration complète', style: 'secondary' },
    ], 5),
  ];
  return panelPayload(card, components);
}

export function setupStepRubric(step: string): string {
  return STEPS.find((s) => s.id === step)?.rubrique ?? 'apercu';
}

export function isSetupStep(step: string): step is SetupStepId {
  return STEPS.some((s) => s.id === step);
}
