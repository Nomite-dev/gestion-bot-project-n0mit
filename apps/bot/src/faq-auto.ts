export const FAQ_AUTO_EXTENSION_ID = 'faq-auto';

export interface FaqAutoRule {
  id: string;
  question: string;
  keywords: readonly string[];
  answer: string;
}

export interface FaqAutoAnswer {
  matched: boolean;
  ruleId?: string;
  question?: string;
  answer: string;
  score: number;
  suggestions?: string[];
}

/** Base FAQ interne, volontairement courte et sans donnée serveur spécifique. */
export const FAQ_AUTO_RULES: readonly FaqAutoRule[] = Object.freeze([
  {
    id: 'ticket',
    question: 'Comment ouvrir un ticket ?',
    keywords: ['ticket', 'tickets', 'support', 'assistance', 'probleme'],
    answer: 'Utilise la commande `ticket` ou le panneau de tickets du serveur pour ouvrir une demande auprès de l’équipe.',
  },
  {
    id: 'signaler',
    question: 'Comment signaler un membre ?',
    keywords: ['signaler', 'signalement', 'abus', 'infraction'],
    answer: 'Ouvre un ticket ou contacte un modérateur avec les éléments utiles : capture, lien et heure des faits.',
  },
  {
    id: 'partenariat',
    question: 'Comment proposer un partenariat ?',
    keywords: ['partenariat', 'partenariats', 'partenaire', 'partenaires'],
    answer: 'La commande `partenariat` ouvre le panneau dédié pour présenter ton serveur et gérer les demandes.',
  },
  {
    id: 'reglement',
    question: 'Où trouver le règlement ?',
    keywords: ['reglement', 'regles', 'charte', 'consignes'],
    answer: 'La commande `reglement` affiche le règlement du serveur. En cas de doute, demande confirmation à l’équipe.',
  },
]);

function normalizeFaqText(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Recherche la meilleure règle FAQ par mots-clés normalisés (accents et casse ignorés). */
export function answerFaqAuto(query: string, rules: readonly FaqAutoRule[] = FAQ_AUTO_RULES): FaqAutoAnswer {
  const normalized = normalizeFaqText(query);
  const suggestions = rules.slice(0, 3).map((rule) => rule.question);
  if (!normalized) {
    return {
      matched: false,
      answer: 'Pose une question pour rechercher une réponse dans la FAQ automatique.',
      score: 0,
      suggestions,
    };
  }
  const words = new Set(normalized.split(/\s+/).filter((word) => word.length >= 3));
  let best: { rule: FaqAutoRule; score: number } | undefined;
  for (const rule of rules) {
    let score = 0;
    for (const keyword of rule.keywords) {
      const key = normalizeFaqText(keyword);
      if (!key) continue;
      if (normalized.includes(key)) score += 2;
      if (words.has(key)) score += 1;
    }
    if (score > 0 && (!best || score > best.score)) best = { rule, score };
  }
  if (!best) {
    return {
      matched: false,
      answer: 'Je n’ai pas trouvé de réponse automatique. Un membre de l’équipe pourra t’aider.',
      score: 0,
      suggestions,
    };
  }
  return {
    matched: true,
    ruleId: best.rule.id,
    question: best.rule.question,
    answer: best.rule.answer,
    score: best.score,
  };
}
