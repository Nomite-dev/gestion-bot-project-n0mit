/** Gabarits de tickets et réponses cohérents : purs, sans Discord ni dépendance au core. */
import { cleanSingleLine, renderExperienceTemplate } from './text';
import { experienceColor, type ExperienceTone } from './tone';

export const EXPERIENCE_FOOTER = 'n0mit GestionBot -Ext';

export interface TicketTemplate {
  id: string;
  label: string;
  description: string;
  emoji: string;
  tone: ExperienceTone;
  defaultSubject: string;
  welcomeTitle: string;
  welcomeBody: string;
  firstResponseTitle: string;
  firstResponseBody: string;
  waitingBody: string;
  escalatedBody: string;
  closedBody: string;
  footer: string;
}

export interface ResponseTemplate {
  id: string;
  label: string;
  description: string;
  tone: ExperienceTone;
  title: string;
  body: string;
  footer: string;
}

export interface RenderedTicketTemplate {
  id: string;
  label: string;
  tone: ExperienceTone;
  color: number;
  title: string;
  description: string;
  fields: Array<{ name: string; value: string; inline: boolean }>;
  footer: string;
}

export interface RenderedResponseTemplate {
  id: string;
  label: string;
  tone: ExperienceTone;
  color: number;
  title: string;
  description: string;
  footer: string;
}

export interface TicketExperiencePreset {
  id: string;
  label: string;
  description: string;
  ticketTemplateIds: readonly string[];
  responseTemplateIds: readonly string[];
}

export const TICKET_TEMPLATES: readonly TicketTemplate[] = [
  {
    id: 'support-technique',
    label: 'Assistance technique',
    description: 'Incident ou difficulté d’utilisation d’un service, d’un bot ou du serveur.',
    emoji: '🛠️',
    tone: 'info',
    defaultSubject: 'Assistance technique',
    welcomeTitle: 'Ticket technique ouvert',
    welcomeBody: 'Bonjour {{user}}, ton ticket **{{subject}}** est ouvert sur {{server}}. Décris le problème, les étapes déjà essayées et le résultat attendu ; {{staff}} te répond dès que possible.',
    firstResponseTitle: 'Prise en charge technique',
    firstResponseBody: 'Bonjour {{user}}, {{staff}} prend en charge **{{ticket}}**. Merci de préciser le message d’erreur exact et, si possible, une capture ou les étapes de reproduction.',
    waitingBody: 'Bonjour {{user}}, nous attendons encore une précision sur **{{ticket}}** : {{missing}}. Sans réponse, le ticket pourra être relancé puis fermé.',
    escalatedBody: 'Bonjour {{user}}, **{{ticket}}** est transmis à {{staff}} pour un diagnostic approfondi. Tu seras informé de la suite ici.',
    closedBody: 'Bonjour {{user}}, **{{ticket}}** est fermé. Motif : {{reason}}. Tu peux rouvrir une demande si le problème revient.',
    footer: EXPERIENCE_FOOTER,
  },
  {
    id: 'question-generale',
    label: 'Question générale',
    description: 'Question sur le fonctionnement du serveur, les règles ou les activités.',
    emoji: '❓',
    tone: 'info',
    defaultSubject: 'Question générale',
    welcomeTitle: 'Question enregistrée',
    welcomeBody: 'Bonjour {{user}}, ta question **{{subject}}** est enregistrée sur {{server}}. Indique le contexte et ce que tu as déjà consulté ; {{staff}} te répondra ici.',
    firstResponseTitle: 'Réponse à ta question',
    firstResponseBody: 'Bonjour {{user}}, {{staff}} revient vers toi concernant **{{ticket}}**. Voici les éléments utiles pour avancer.',
    waitingBody: 'Bonjour {{user}}, peux-tu préciser {{missing}} pour que nous puissions répondre à **{{ticket}}** ?',
    escalatedBody: 'Bonjour {{user}}, ta question **{{ticket}}** est transmise à {{staff}}, qui dispose de l’information demandée.',
    closedBody: 'Bonjour {{user}}, **{{ticket}}** est fermé après réponse. Motif : {{reason}}.',
    footer: EXPERIENCE_FOOTER,
  },
  {
    id: 'signalement',
    label: 'Signalement',
    description: 'Situation à signaler, comportement problématique ou contenu inapproprié.',
    emoji: '🚩',
    tone: 'warn',
    defaultSubject: 'Signalement',
    welcomeTitle: 'Signalement pris en compte',
    welcomeBody: 'Bonjour {{user}}, ton signalement **{{subject}}** est enregistré sur {{server}}. Donne les faits, les personnes concernées et les preuves utiles ; reste factuel et évite les échanges publics.',
    firstResponseTitle: 'Signalement en cours d’examen',
    firstResponseBody: 'Bonjour {{user}}, {{staff}} examine **{{ticket}}**. Merci de ne pas modifier ou supprimer les éléments concernés pendant l’analyse.',
    waitingBody: 'Bonjour {{user}}, il manque {{missing}} pour poursuivre l’examen de **{{ticket}}**.',
    escalatedBody: 'Bonjour {{user}}, **{{ticket}}** est escaladé à {{staff}} pour traitement confidentiel.',
    closedBody: 'Bonjour {{user}}, **{{ticket}}** est clos. Motif : {{reason}}. Les éléments restent confidentiels.',
    footer: EXPERIENCE_FOOTER,
  },
  {
    id: 'partenariat',
    label: 'Partenariat',
    description: 'Proposition de collaboration, d’événement ou de partenariat avec le serveur.',
    emoji: '🤝',
    tone: 'success',
    defaultSubject: 'Partenariat',
    welcomeTitle: 'Proposition de partenariat reçue',
    welcomeBody: 'Bonjour {{user}}, ta proposition **{{subject}}** est bien reçue sur {{server}}. Présente l’organisation, l’objectif et les modalités proposées ; {{staff}} reviendra vers toi.',
    firstResponseTitle: 'Proposition à l’étude',
    firstResponseBody: 'Bonjour {{user}}, {{staff}} étudie **{{ticket}}** et te fera un retour après vérification des informations.',
    waitingBody: 'Bonjour {{user}}, peux-tu confirmer {{missing}} afin de compléter **{{ticket}}** ?',
    escalatedBody: 'Bonjour {{user}}, **{{ticket}}** est transmis à {{staff}} pour validation.',
    closedBody: 'Bonjour {{user}}, **{{ticket}}** est fermé. Motif : {{reason}}.',
    footer: EXPERIENCE_FOOTER,
  },
];

export const RESPONSE_TEMPLATES: readonly ResponseTemplate[] = [
  {
    id: 'accuse-reception',
    label: 'Accusé de réception',
    description: 'Confirme la réception et pose le cadre de la réponse.',
    tone: 'info',
    title: 'Demande reçue',
    body: 'Bonjour {{user}}, votre demande **{{ticket}}** a bien été reçue sur {{server}}. {{staff}} en prend connaissance et vous répondra dès que possible.',
    footer: EXPERIENCE_FOOTER,
  },
  {
    id: 'attente-information',
    label: 'Attente d’informations',
    description: 'Demande un complément sans fermer le ticket.',
    tone: 'warn',
    title: 'Complément demandé',
    body: 'Bonjour {{user}}, peux-tu préciser {{missing}} pour que {{staff}} puisse poursuivre **{{ticket}}** ?',
    footer: EXPERIENCE_FOOTER,
  },
  {
    id: 'escalade',
    label: 'Escalade',
    description: 'Annonce un transfert vers un responsable ou un autre pôle.',
    tone: 'warn',
    title: 'Ticket transmis',
    body: 'Bonjour {{user}}, **{{ticket}}** est transmis à {{staff}} pour un traitement approfondi. Merci de rester dans ce salon pour la suite.',
    footer: EXPERIENCE_FOOTER,
  },
  {
    id: 'resolution',
    label: 'Résolution',
    description: 'Indique qu’une solution ou réponse a été proposée.',
    tone: 'success',
    title: 'Solution proposée',
    body: 'Bonjour {{user}}, une solution a été proposée pour **{{ticket}}**. Confirme si tout est réglé de ton côté ; sinon indique ce qui bloque encore.',
    footer: EXPERIENCE_FOOTER,
  },
  {
    id: 'fermeture',
    label: 'Fermeture',
    description: 'Clôture le ticket avec un motif lisible.',
    tone: 'neutral',
    title: 'Ticket fermé',
    body: 'Bonjour {{user}}, **{{ticket}}** est fermé. Motif : {{reason}}. Tu peux ouvrir une nouvelle demande si nécessaire.',
    footer: EXPERIENCE_FOOTER,
  },
  {
    id: 'relance',
    label: 'Relance',
    description: 'Relance poliment un ticket resté sans réponse.',
    tone: 'info',
    title: 'Relance amicale',
    body: 'Bonjour {{user}}, petit rappel concernant **{{ticket}}**. Sans réponse de ta part, le ticket pourra être clos prochainement.',
    footer: EXPERIENCE_FOOTER,
  },
];

export const TICKET_EXPERIENCE_PRESETS: readonly TicketExperiencePreset[] = [
  {
    id: 'support',
    label: 'Support',
    description: 'Gabarits orientés assistance et suivi de ticket.',
    ticketTemplateIds: ['support-technique', 'question-generale'],
    responseTemplateIds: ['accuse-reception', 'attente-information', 'escalade', 'fermeture'],
  },
  {
    id: 'communaute',
    label: 'Communauté',
    description: 'Gabarits pour les signalements et les propositions de partenariat.',
    ticketTemplateIds: ['signalement', 'partenariat'],
    responseTemplateIds: ['accuse-reception', 'attente-information', 'resolution', 'fermeture'],
  },
  {
    id: 'rp-scolaire',
    label: 'RP scolaire',
    description: 'Gabarits sans effet sur school-rp, les quotas ou les licences.',
    ticketTemplateIds: ['question-generale', 'signalement'],
    responseTemplateIds: ['accuse-reception', 'resolution', 'fermeture'],
  },
];

function buildTemplateContext(values: Record<string, unknown>): Record<string, unknown> {
  const context: Record<string, unknown> = { ...values };
  const defaults: Array<[string, string]> = [
    ['user', 'le membre'],
    ['staff', 'l’équipe de support'],
    ['ticket', 'le ticket'],
    ['subject', 'la demande'],
    ['server', 'ce serveur'],
    ['reason', 'non précisé'],
    ['missing', 'les informations manquantes'],
  ];
  for (const [key, fallback] of defaults) {
    if (!cleanSingleLine(context[key], 300)) context[key] = fallback;
  }
  return context;
}

export function getTicketTemplate(id: string): TicketTemplate | undefined {
  return TICKET_TEMPLATES.find((template) => template.id === id);
}

export function getResponseTemplate(id: string): ResponseTemplate | undefined {
  return RESPONSE_TEMPLATES.find((template) => template.id === id);
}

export function getTicketExperiencePreset(id: string): TicketExperiencePreset | undefined {
  return TICKET_EXPERIENCE_PRESETS.find((preset) => preset.id === id);
}

export function renderTicketTemplate(templateId: string, values: Record<string, unknown> = {}): RenderedTicketTemplate | null {
  const template = getTicketTemplate(templateId);
  if (!template) return null;
  const subject = cleanSingleLine(values.subject, 120) || template.defaultSubject;
  const context = buildTemplateContext({ ...values, subject });
  const title = renderExperienceTemplate(template.welcomeTitle, context);
  const description = renderExperienceTemplate(template.welcomeBody, context);
  return {
    id: template.id,
    label: template.label,
    tone: template.tone,
    color: experienceColor(template.tone),
    title,
    description,
    fields: [
      { name: 'Gabarit', value: cleanSingleLine(template.label, 256), inline: true },
      { name: 'Sujet', value: subject, inline: true },
    ],
    footer: cleanSingleLine(template.footer, 2048),
  };
}

export function renderResponseTemplate(responseId: string, values: Record<string, unknown> = {}): RenderedResponseTemplate | null {
  const template = getResponseTemplate(responseId);
  if (!template) return null;
  const context = buildTemplateContext(values);
  return {
    id: template.id,
    label: template.label,
    tone: template.tone,
    color: experienceColor(template.tone),
    title: renderExperienceTemplate(template.title, context),
    description: renderExperienceTemplate(template.body, context),
    footer: cleanSingleLine(template.footer, 2048),
  };
}
