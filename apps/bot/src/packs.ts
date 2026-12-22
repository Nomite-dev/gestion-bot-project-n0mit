import { PermissionFlagsBits } from 'discord.js';
import type { Command } from './commands';
import { prisma } from '@nomite/database';
import { attemptDiscordAction, clipActionText, failureEmbed, successEmbed } from './action-feedback';
import { boundedNotice } from './command-quality';
import { parseRoleColor } from './command-quality-lot3';

const U = 'Utilite';
const F = 'Jeux';
const A = 'Administration';
const M = 'Moderation';

export const PACKS: Command[] = [];

type CtxLike = { args: string[]; guild: unknown; member: unknown; channelId: string };
type Target = { value?: string; member?: unknown; role?: string; number?: number } | undefined;

function txt(ctx: { args: string[] }, target?: { value?: string }): string {
  return String(target?.value ?? ctx.args.join(' ')).trim();
}

function numbers(ctx: { args: string[] }, target?: { value?: string }): number[] {
  const raw = ((target?.value ?? '') + ' ' + ctx.args.join(' ')).match(/-?\d+(?:[.,]\d+)?/g) ?? [];
  return raw.map((x) => Number(x.replace(',', '.')));
}

function cut(s: string, max = 900): string {
  return s.length > max ? s.slice(0, max) + ' ...' : s;
}

const TEXTS: Array<{ n: string; d: string; f: (s: string) => string }> = [
  { n: 'majuscules', d: 'Met un texte en majuscules.', f: (s) => s.toUpperCase() },
  { n: 'minuscules', d: 'Met un texte en minuscules.', f: (s) => s.toLowerCase() },
  { n: 'inverse', d: 'Retourne un texte a l envers.', f: (s) => Array.from(s).reverse().join('') },
  { n: 'titre', d: 'Met la premiere lettre de chaque mot en majuscule.', f: (s) => s.replace(/\S+/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()) },
  { n: 'slug', d: 'Transforme un texte en identifiant sans espaces.', f: (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') },
  { n: 'mots', d: 'Compte les mots et caracteres d un texte.', f: (s) => (s.trim().match(/\S+/g) || []).length + ' mots, ' + s.length + ' caracteres' },
  { n: 'voyelles', d: 'Compte les voyelles d un texte.', f: (s) => (s.match(/[aeiouyàâéêëîïôöùûü]/gi) || []).length + ' voyelles sur ' + s.length + ' caracteres' },
  { n: 'palindrome', d: 'Dit si un texte se lit dans les deux sens.', f: (s) => { const c = s.toLowerCase().replace(/[^a-z0-9]/g, ''); return c === Array.from(c).reverse().join('') ? 'Oui, palindrome.' : 'Non, pas un palindrome.'; } },
  { n: 'tri', d: 'Trie les lettres d un texte.', f: (s) => Array.from(s).sort().join('') },
  { n: 'unique', d: 'Supprime les lettres en double.', f: (s) => Array.from(new Set(Array.from(s))).join('') },
  { n: 'ascii', d: 'Donne le code ASCII de chaque lettre.', f: (s) => Array.from(s).map((c) => c.charCodeAt(0)).join(' ') },
  { n: 'binaire', d: 'Traduit un texte en binaire.', f: (s) => Array.from(s).map((c) => c.charCodeAt(0).toString(2).padStart(8, '0')).join(' ') },
  { n: 'hexa', d: 'Traduit un texte en hexadecimal.', f: (s) => Array.from(s).map((c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join(' ') },
  { n: 'morse', d: 'Traduit un texte en morse.', f: (s) => { const m: Record<string, string> = { a: '.-', b: '-...', c: '-.-.', d: '-..', e: '.', f: '..-.', g: '--.', h: '....', i: '..', j: '.---', k: '-.-', l: '.-..', m: '--', n: '-.', o: '---', p: '.--.', q: '--.-', r: '.-.', s: '...', t: '-', u: '..-', v: '...-', w: '.--', x: '-..-', y: '-.--', z: '--..', ' ': '/' }; return Array.from(s.toLowerCase()).map((c) => m[c] || c).join(' '); } },
  { n: 'camel', d: 'Transforme en camelCase.', f: (s) => s.toLowerCase().replace(/[^a-z0-9]+(.)/g, (_m, c: string) => c.toUpperCase()) },
  { n: 'snake', d: 'Transforme en snake_case.', f: (s) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_') },
  { n: 'kebab', d: 'Transforme en kebab-case.', f: (s) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-') },
  { n: 'initiale', d: 'Garde la premiere lettre de chaque mot.', f: (s) => s.split(/\s+/).map((w) => w.charAt(0).toUpperCase()).join('') },
  { n: 'compte-lettre', d: 'Compte une lettre dans un texte.', f: (s) => { const p = s.split(' '); const l = p[0] || ''; const t = p.slice(1).join(' '); return 'La lettre ' + l + ' apparait ' + (t.toLowerCase().split(l.toLowerCase()).length - 1) + ' fois.'; } },
  { n: 'mot-inverse', d: 'Inverse l ordre des mots.', f: (s) => s.split(/\s+/).reverse().join(' ') },
];

for (const t of TEXTS) {
  PACKS.push({
    name: t.n,
    category: U,
    description: t.d,
    options: [{ name: 'texte', description: 'Texte a traiter', type: 'string', required: true }],
    run: async (ctx, target) => {
      const v = txt(ctx, target);
      if (!v) return { title: 'Texte manquant', description: 'Ajoute un texte apres la commande.' };
      try {
        return { title: t.n, description: cut(t.f(v)) };
      } catch {
        return { title: 'Texte non traite', description: 'Reessaie avec un texte plus simple.' };
      }
    },
  });
}


const CALCS: Array<{ n: string; d: string; f: (a: number[]) => string }> = [
  { n: 'addition', d: 'Additionne des nombres.', f: (a) => String(a.reduce((x, y) => x + y, 0)) },
  { n: 'soustraction', d: 'Soustrait les nombres donnes.', f: (a) => String(a.reduce((x, y) => x - y)) },
  { n: 'multiplication', d: 'Multiplie des nombres.', f: (a) => String(a.reduce((x, y) => x * y, 1)) },
  { n: 'division', d: 'Divise les nombres donnes.', f: (a) => (a.length > 1 && a[1] !== 0 ? String(a.reduce((x, y) => x / y)) : 'Division par zero impossible.') },
  { n: 'modulo', d: 'Reste de la division entiere.', f: (a) => (a.length > 1 && a[1] !== 0 ? String(a[0]! % a[1]!) : 'Deux nombres attendus.') },
  { n: 'puissance', d: 'Eleve un nombre a une puissance.', f: (a) => (a.length > 1 ? String(Math.pow(a[0]!, a[1]!)) : 'Deux nombres attendus.') },
  { n: 'racine', d: 'Racine carree d un nombre.', f: (a) => (a[0]! >= 0 ? String(Math.sqrt(a[0]!)) : 'Nombre negatif impossible.') },
  { n: 'arrondi', d: 'Arrondit a l entier le plus proche.', f: (a) => String(Math.round(a[0] ?? 0)) },
  { n: 'pourcentage', d: 'Calcule un pourcentage.', f: (a) => (a.length > 1 ? String((a[0]! * a[1]!) / 100) : 'Deux nombres attendus.') },
  { n: 'moyenne', d: 'Moyenne des nombres donnes.', f: (a) => (a.length ? String(a.reduce((x, y) => x + y, 0) / a.length) : 'Aucun nombre.') },
  { n: 'minimum', d: 'Plus petit des nombres.', f: (a) => (a.length ? String(Math.min.apply(null, a)) : 'Aucun nombre.') },
  { n: 'maximum', d: 'Plus grand des nombres.', f: (a) => (a.length ? String(Math.max.apply(null, a)) : 'Aucun nombre.') },
  { n: 'factorielle', d: 'Factorielle d un entier de 0 a 12.', f: (a) => { const v = Math.floor(a[0] ?? 0); if (v < 0 || v > 12) return 'Entre 0 et 12.'; let r = 1; for (let i = 2; i <= v; i++) r *= i; return String(r); } },
  { n: 'pair', d: 'Dit si un nombre est pair.', f: (a) => ((a[0] ?? 0) % 2 === 0 ? 'Oui, il est pair.' : 'Non, il est impair.') },
  { n: 'premier', d: 'Dit si un nombre est premier.', f: (a) => { const v = Math.floor(a[0] ?? 0); if (v < 2) return 'Non.'; for (let i = 2; i * i <= v; i++) if (v % i === 0) return 'Non, divisible par ' + i + '.'; return 'Oui, ' + v + ' est premier.'; } },
  { n: 'pgcd', d: 'Plus grand commun diviseur de deux nombres.', f: (a) => { if (a.length < 2) return 'Deux nombres attendus.'; let x = Math.abs(Math.floor(a[0]!)); let y = Math.abs(Math.floor(a[1]!)); while (y) { const t = y; y = x % y; x = t; } return String(x); } },
  { n: 'signe', d: 'Indique le signe d un nombre.', f: (a) => ((a[0] ?? 0) > 0 ? 'Positif' : (a[0] ?? 0) < 0 ? 'Negatif' : 'Nul') },
  { n: 'table', d: 'Table de multiplication d un nombre.', f: (a) => { const v = Math.floor(a[0] ?? 0); const l: string[] = []; for (let i = 1; i <= 10; i++) l.push(v + ' x ' + i + ' = ' + v * i); return l.join(' | '); } },
];

for (const c of CALCS) {
  PACKS.push({
    name: c.n,
    category: U,
    description: c.d,
    options: [{ name: 'nombres', description: 'Un ou plusieurs nombres', type: 'string', required: true }],
    run: async (ctx, target) => {
      const a = numbers(ctx, target);
      if (!a.length) return { title: 'Nombres manquants', description: 'Exemple : 12 7' };
      return { title: c.n, description: c.f(a) };
    },
  });
}

const pick = <T>(a: T[]): T => a[Math.floor(Math.random() * a.length)]!;

const FUNS: Array<{ n: string; d: string; f: () => string; opt?: string }> = [
  { n: 'couleur', d: 'Donne une couleur au hasard.', f: () => pick(['rouge', 'bleu', 'vert', 'jaune', 'violet', 'orange', 'rose', 'turquoise', 'noir', 'blanc']) },
  { n: 'animal', d: 'Donne un animal au hasard.', f: () => pick(['loup', 'renard', 'panda', 'tigre', 'dauphin', 'aigle', 'hibou', 'loutre', 'lynx', 'corbeau']) },
  { n: 'emoji', d: 'Donne un emoji au hasard.', f: () => pick(['🎉', '🔥', '🚀', '🌊', '🍀', '⚡', '🌙', '🍕', '🎲', '🦊']) },
  { n: 'compliment', d: 'Envoie un compliment.', f: () => pick(['Tu es quelqu un de fiable.', 'Ton energie fait du bien au serveur.', 'Tu expliques bien les choses.', 'Tu es plus utile que tu ne le penses.', 'Ton humour passe toujours.']) },
  { n: 'devinette', d: 'Pose une devinette.', f: () => pick(['Qu est-ce qui a des dents mais ne mord pas ? Un peigne.', 'Plus j en prends, plus j en laisse. Qu est-ce que c est ? Des pas.', 'Qu est-ce qui monte et descend sans bouger ? Un escalier.']) },
  { n: 'conseil', d: 'Donne un conseil du jour.', f: () => pick(['Fais la chose la plus difficile en premier.', 'Reponds aux messages importants avant de scroller.', 'Un petit pas vaut mieux qu un grand plan.', 'Note tes idees avant de les oublier.', 'Coupe les notifications une heure par jour.']) },
  { n: 'sort', d: 'Lance un sort imaginaire.', f: () => pick(['Tu gagnes 3 points de concentration.', 'Un cafe apparait devant toi.', 'Ta prochaine blague fera rire.', 'Tu evites une file d attente demain.', 'Tu trouves 2 euros dans une poche.']) },
  { n: 'note', d: 'Note un message ou une idee sur 10.', f: () => String(Math.floor(Math.random() * 11)) + '/10' },
  { n: 'roulette', d: 'Roulette russe sans danger.', f: () => pick(['Clac. Tu es elimine.', 'Clac. Tu es elimine.', 'Clac. Tu es elimine.', 'Clac. Tu es elimine.', 'Passe. Tu survis.']) },
  { n: 'piece', d: 'Lance une piece.', f: () => pick(['Pile', 'Face']) },
  { n: 'de20', d: 'Lance un de a 20 faces.', f: () => String(Math.floor(Math.random() * 20) + 1) },
  { n: 'de100', d: 'Lance un de a 100 faces.', f: () => String(Math.floor(Math.random() * 100) + 1) },
  { n: 'equipe', d: 'Sépare des noms en deux équipes.', f: () => 'Donne des noms separes par des virgules.', opt: 'texte' },
  { n: 'amour', d: 'Calcule une compatibilite amoureuse imaginaire.', f: () => String(Math.floor(Math.random() * 101)) + ' %' },
  { n: 'quote', d: 'Affiche une citation courte.', f: () => pick(['Fais simple, fais juste.', 'Le temps est le seul luxe.', 'On apprend en faisant.', 'Rien ne remplace la pratique.']) },
  { n: 'signe-zodiaque', d: 'Donne un signe du zodiaque au hasard.', f: () => pick(['Belier', 'Taureau', 'Gemaux', 'Cancer', 'Lion', 'Vierge', 'Balance', 'Scorpion', 'Sagittaire', 'Capricorne', 'Verseau', 'Poissons']) },
  { n: 'chiffre', d: 'Donne ta journee en un chiffre.', f: () => String(Math.floor(Math.random() * 10) + 1) + '/10' },
  { n: 'cafe', d: 'Choisit une boisson chaude.', f: () => pick(['espresso', 'cappuccino', 'the vert', 'chocolat chaud', 'cafe filtre', 'latte']) },
  { n: 'film', d: 'Propose un film au hasard.', f: () => pick(['Inception', 'Le Nom de la rose', 'Interstellar', 'Le Fabuleux Destin d Amelie Poulain', 'Whiplash', 'Parasite']) },
  { n: 'musique', d: 'Propose un style musical au hasard.', f: () => pick(['jazz', 'electro', 'rap', 'classique', 'rock', 'lo-fi']) },
];

for (const f of FUNS) {
  PACKS.push({
    name: f.n,
    category: F,
    description: f.d,
    options: f.opt ? [{ name: f.opt, description: 'Texte libre', type: 'string' }] : undefined,
    run: async (ctx, target) => {
      if (f.n === 'equipe') {
        const names = txt(ctx, target).split(/[,;]+/).map((x) => x.trim()).filter(Boolean);
        if (names.length < 2) return { title: 'Noms manquants', description: 'Exemple : alice, bob, chloe, david' };
        const shuffled = names.sort(() => Math.random() - 0.5);
        const half = Math.ceil(shuffled.length / 2);
        return { title: 'Equipes', fields: [{ name: 'Equipe 1', value: shuffled.slice(0, half).join(', '), inline: true }, { name: 'Equipe 2', value: shuffled.slice(half).join(', ') || 'personne', inline: true }] };
      }
      return { title: f.n, description: f.f() };
    },
  });
}


const g = (ctx: { guild: unknown }) => ctx.guild as any;

const INFOS: Array<{ n: string; d: string; f: (ctx: any) => string | Record<string, unknown> }> = [
  { n: 'botinfo', d: 'Résumé du bot et de son hébergement.', f: (ctx) => 'Nom : ' + ctx.botName + ' | Plan : ' + ctx.plan + ' | Licence : ' + ctx.licence + ' | Ping : ' + ctx.pingMs + ' ms | Serveurs : ' + ctx.guildCount },
  { n: 'saloncount', d: 'Nombre de salons du serveur.', f: (ctx) => String(g(ctx).channels.cache.size) + ' salons' },
  { n: 'rolecount', d: 'Nombre de rôles du serveur.', f: (ctx) => String(g(ctx).roles.cache.size) + ' rôles' },
  { n: 'emojicount', d: 'Nombre d emojis du serveur.', f: (ctx) => String(g(ctx).emojis.cache.size) + ' emojis' },
  { n: 'boosters', d: 'Liste des boosters du serveur.', f: (ctx) => { const l = g(ctx).members.cache.filter((m: any) => m.premiumSince).map((m: any) => m.user.tag); return l.length ? l.slice(0, 25).join(', ') : 'Aucun booster.'; } },
  { n: 'stickers', d: 'Liste les stickers du serveur.', f: (ctx) => { const l = Array.from(g(ctx).stickers.cache.values()).map((s: any) => s.name); return l.length ? l.join(', ') : 'Aucun sticker.'; } },
  { n: 'serveurage', d: 'Date de création du serveur.', f: (ctx) => g(ctx).createdAt.toLocaleString('fr-FR') },
  { n: 'vanity', d: 'Lien personnalise du serveur.', f: (ctx) => g(ctx).vanityURLCode ? 'discord.gg/' + g(ctx).vanityURLCode : 'Aucun lien personnalise.' },
  { n: 'region', d: 'Region vocale du serveur.', f: (ctx) => String(g(ctx).preferredLocale || 'inconnue') },
  { n: 'verification', d: 'Niveau de vérification du serveur.', f: (ctx) => String(g(ctx).verificationLevel) },
  { n: 'proprietaire', d: 'Propriétaire du serveur.', f: (ctx) => '<@' + g(ctx).ownerId + '>' },
  { n: 'permissions', d: 'Permissions d un membre dans le serveur.', f: (ctx) => { const m = (ctx.member as any); return m ? m.permissions.toArray().slice(0, 40).join(', ') : 'Membre inconnu.'; } },
  { n: 'joinedat', d: 'Date d arrivee d un membre.', f: (ctx) => { const m = (ctx.member as any); return m && m.joinedAt ? m.joinedAt.toLocaleString('fr-FR') : 'Inconnue.'; } },
  { n: 'userage', d: 'Age du compte Discord d un membre.', f: (ctx) => { const m = (ctx.member as any); if (!m) return 'Membre inconnu.'; const d = Math.floor((Date.now() - m.user.createdTimestamp) / 86400000); return 'Compte crée il y a ' + d + ' jours.'; } },
];

for (const i of INFOS) {
  PACKS.push({
    name: i.n,
    category: U,
    description: i.d,
    run: async (ctx) => {
      try {
        if (!ctx.guild) return { title: 'Serveur seulement', description: 'Cette commande ne marche que dans un serveur.' };
        const out = i.f(ctx);
        return typeof out === 'string' ? { title: i.n, description: cut(out) } : { title: i.n, ...(out as object) };
      } catch {
        return { title: i.n, description: 'Information indisponible.' };
      }
    },
  });
}

PACKS.push(
  {
    name: 'createrole',
    alias: ['creer-role'],
    category: A,
    description: 'Crée un rôle sur le serveur.',
    permission: PermissionFlagsBits.ManageRoles,
    options: [{ name: 'texte', description: 'Nom du rôle', type: 'string', required: true }],
    run: async (ctx, target) => {
      if (!ctx.guild) return { title: 'Serveur seulement' };
      const name = txt(ctx, target) || 'nouveau-rôle';
      const role = await g(ctx).roles.create({ name, reason: 'Création par commande' });
      return { title: 'Rôle crée', description: role.name + ' (' + role.id + ')' };
    },
  },
  {
    name: 'delrole',
    alias: ['supprimer-role'],
    category: A,
    description: 'Supprime un rôle du serveur.',
    permission: PermissionFlagsBits.ManageRoles,
    options: [{ name: 'role', description: 'Nom du rôle à supprimer', type: 'string', required: true, autocomplete: true }],
    run: async (ctx) => {
      if (!ctx.guild) return { title: 'Serveur seulement' };
      const key = ctx.args.join(' ').toLowerCase();
      const role = g(ctx).roles.cache.find((r: any) => r.name.toLowerCase() === key || r.id === key);
      if (!role) return { title: 'Rôle introuvable' };
      await role.delete('Suppression par commande');
      return { title: 'Rôle supprime', description: role.name };
    },
  },
  {
    name: 'renamerole',
    alias: ['renommer-role'],
    category: A,
    description: 'Renomme un rôle.',
    permission: PermissionFlagsBits.ManageRoles,
    options: [{ name: 'role', description: 'Rôle à renommer', type: 'string', required: true, autocomplete: true }, { name: 'nouveau', description: 'Nouveau nom du rôle', type: 'string', required: true }],
    run: async (ctx) => {
      if (!ctx.guild) return { title: 'Serveur seulement' };
      const key = (ctx.args[0] || '').toLowerCase();
      const nouveau = ctx.args.slice(1).join(' ');
      const role = g(ctx).roles.cache.find((r: any) => r.name.toLowerCase() === key || r.id === key);
      if (!role || !nouveau) return { title: 'Usage', description: 'renamerole ancien-nom nouveau-nom' };
      await role.setName(nouveau, 'Renommage par commande');
      return { title: 'Rôle renomme', description: nouveau };
    },
  },
  {
    name: 'rolecolor',
    alias: ['couleur-role'],
    category: A,
    description: 'Change la couleur d un rôle.',
    permission: PermissionFlagsBits.ManageRoles,
    options: [{ name: 'role', description: 'Rôle à colorer', type: 'string', required: true, autocomplete: true }, { name: 'couleur', description: 'Couleur hexadécimale, par exemple #2f62f0', type: 'string', required: true }],
    run: async (ctx) => {
      if (!ctx.guild) return boundedNotice('Serveur uniquement', 'Change la couleur d un role depuis un serveur.');
      const key = (ctx.args[0] || '').trim().toLowerCase();
      const parsed = parseRoleColor(ctx.args[1] || '#2f62f0');
      if (!parsed.ok) return boundedNotice('Couleur invalide', parsed.description);
      const role = [...g(ctx).roles.cache.values()].find((x: any) => String(x.name).toLowerCase() === key || x.id === key);
      if (!role) return boundedNotice('Role introuvable', 'Donne le nom exact du role en premier.');
      const changed = await attemptDiscordAction(() => role.setColor(parsed.color, 'Couleur par commande'));
      if (!changed.ok) return failureEmbed('Couleur impossible', changed.error, { action: 'Changer la couleur du role', target: role.name });
      return successEmbed('Couleur changee', role.name + ' en ' + parsed.color + '.', [
        { name: 'Role', value: role.name, inline: true },
        { name: 'Couleur', value: parsed.color, inline: true },
      ]);
    },
  },
  {
    name: 'rolehoist',
    category: A,
    description: 'Affiche ou masque un rôle séparément dans la liste.',
    permission: PermissionFlagsBits.ManageRoles,
    options: [{ name: 'role', description: 'Rôle à afficher ou masquer', type: 'string', required: true, autocomplete: true }],
    run: async (ctx) => {
      if (!ctx.guild) return { title: 'Serveur seulement' };
      const key = ctx.args.join(' ').toLowerCase();
      const role = g(ctx).roles.cache.find((r: any) => r.name.toLowerCase() === key || r.id === key);
      if (!role) return { title: 'Rôle introuvable' };
      await role.setHoist(!role.hoist, 'Affichage par commande');
      return { title: 'Rôle ' + (role.hoist ? 'affiche' : 'masque'), description: role.name };
    },
  },
  {
    name: 'rolemention',
    category: A,
    description: 'Autorise ou interdit la mention d un rôle.',
    permission: PermissionFlagsBits.ManageRoles,
    options: [{ name: 'role', description: 'Rôle à cibler', type: 'string', required: true, autocomplete: true }],
    run: async (ctx) => {
      if (!ctx.guild) return { title: 'Serveur seulement' };
      const key = ctx.args.join(' ').toLowerCase();
      const role = g(ctx).roles.cache.find((r: any) => r.name.toLowerCase() === key || r.id === key);
      if (!role) return { title: 'Rôle introuvable' };
      await role.setMentionable(!role.mentionable, 'Mention par commande');
      return { title: 'Rôle ' + (role.mentionable ? 'mentionnable' : 'non mentionnable'), description: role.name };
    },
  },
  {
    name: 'createchannel',
    alias: ['creer-salon'],
    category: A,
    description: 'Crée un salon textuel.',
    permission: PermissionFlagsBits.ManageChannels,
    options: [{ name: 'texte', description: 'Nom du salon', type: 'string', required: true }],
    run: async (ctx, target) => {
      if (!ctx.guild) return { title: 'Serveur seulement' };
      const name = (txt(ctx, target) || 'nouveau-salon').toLowerCase().replace(/\s+/g, '-').slice(0, 90);
      const ch = await g(ctx).channels.create({ name, type: 0 });
      return { title: 'Salon crée', description: '<#' + ch.id + '>' };
    },
  },
  {
    name: 'delchannel',
    alias: ['supprimer-salon'],
    category: A,
    description: 'Supprime le salon courant.',
    permission: PermissionFlagsBits.ManageChannels,
    run: async (ctx) => {
      if (!ctx.guild) return { title: 'Serveur seulement' };
      const ch = g(ctx).channels.cache.get(ctx.channelId) as { id?: string; name?: string; deletable?: boolean; delete?: (reason?: string) => Promise<unknown>; send?: (payload: unknown) => Promise<unknown> } | undefined;
      const channelName = clipActionText(ch?.name ?? ctx.channelId, 80) || 'salon';
      if (!ch || typeof ch.delete !== 'function') return failureEmbed('Suppression impossible', { code: 10003 }, { action: 'Supprimer le salon', target: '#' + channelName });
      if (ch.deletable === false) return failureEmbed('Suppression impossible', { code: 50013 }, { action: 'Supprimer le salon', target: '#' + channelName });
      setTimeout(() => {
        void attemptDiscordAction(() => ch.delete!('Suppression par commande')).then((result) => {
          if (result.ok) return;
          const notice = failureEmbed('Suppression impossible', result.error, { action: 'Supprimer le salon', target: '#' + channelName });
          const content = clipActionText(notice.title + ' : ' + (notice.description ?? ''), 1800);
          if (typeof ch.send === 'function') void Promise.resolve(ch.send({ content })).catch(() => {});
        });
      }, 3000);
      return successEmbed('Suppression programmee', 'Le salon #' + channelName + ' sera supprime dans 3 secondes.', [
        { name: 'Salon', value: '#' + channelName, inline: true },
      ]);
    },
  },
  {
    name: 'renamechannel',
    alias: ['renommer-salon'],
    category: A,
    description: 'Renomme le salon courant.',
    permission: PermissionFlagsBits.ManageChannels,
    options: [{ name: 'texte', description: 'Nouveau nom', type: 'string', required: true }],
    run: async (ctx, target) => {
      if (!ctx.guild) return { title: 'Serveur seulement' };
      const ch = g(ctx).channels.cache.get(ctx.channelId);
      const name = (txt(ctx, target) || '').toLowerCase().replace(/\s+/g, '-').slice(0, 90);
      if (!ch || !name) return { title: 'Nom manquant' };
      await ch.setName(name, 'Renommage par commande');
      return { title: 'Salon renomme', description: '#' + name };
    },
  },
  {
    name: 'settopic',
    alias: ['sujet'],
    category: A,
    description: 'Definit la description du salon courant.',
    permission: PermissionFlagsBits.ManageChannels,
    options: [{ name: 'texte', description: 'Description', type: 'string', required: true }],
    run: async (ctx, target) => {
      if (!ctx.guild) return { title: 'Serveur seulement' };
      const ch = g(ctx).channels.cache.get(ctx.channelId);
      if (!ch || !ch.setTopic) return { title: 'Salon textuel seulement' };
      await ch.setTopic(txt(ctx, target).slice(0, 1024), 'Sujet par commande');
      return { title: 'Description mise a jour' };
    },
  },
  {
    name: 'cacher',
    alias: ['masquer'],
    category: A,
    description: 'Cache le salon courant pour les membres.',
    permission: PermissionFlagsBits.ManageChannels,
    run: async (ctx) => {
      if (!ctx.guild) return { title: 'Serveur seulement' };
      const ch = g(ctx).channels.cache.get(ctx.channelId);
      if (!ch) return { title: 'Salon introuvable' };
      await ch.permissionOverwrites.edit(g(ctx).id, { ViewChannel: false }).catch(() => {});
      return { title: 'Salon cache' };
    },
  },
  {
    name: 'montrer',
    alias: ['afficher'],
    category: A,
    description: 'Rend le salon courant visible pour les membres.',
    permission: PermissionFlagsBits.ManageChannels,
    run: async (ctx) => {
      if (!ctx.guild) return { title: 'Serveur seulement' };
      const ch = g(ctx).channels.cache.get(ctx.channelId);
      if (!ch) return { title: 'Salon introuvable' };
      await ch.permissionOverwrites.edit(g(ctx).id, { ViewChannel: null }).catch(() => {});
      return { title: 'Salon visible' };
    },
  },
  {
    name: 'softban',
    category: M,
    description: 'Bannit puis debannit aussitot pour effacer les messages.',
    permission: PermissionFlagsBits.BanMembers,
    options: [{ name: 'membre', description: 'Membre vise', type: 'member', required: true }],
    run: async (ctx, target) => {
      const m = (target?.member as any) ?? null;
      if (!m || !ctx.guild) return { title: 'Membre introuvable' };
      await m.ban({ deleteMessageSeconds: 604800, reason: 'Softban' });
      await g(ctx).bans.remove(m.id, 'Softban');
      return { title: 'Softban applique', description: m.user.tag + ' peut revenir, ses messages sont supprimes.' };
    },
  },
  {
    name: 'clearwarns',
    category: M,
    description: 'Efface les avertissements d un membre.',
    permission: PermissionFlagsBits.ModerateMembers,
    options: [{ name: 'membre', description: 'Membre vise', type: 'member', required: true }],
    run: async (ctx, target) => {
      const m = (target?.member as any) ?? null;
      if (!m || !ctx.guild) return { title: 'Membre introuvable' };
      const r = await prisma.sanction.deleteMany({ where: { botId: ctx.botId, guildId: ctx.guild.id, userId: m.id, type: 'warn' } }).catch(() => ({ count: 0 }));
      return { title: 'Avertissements effaces', description: r.count + ' avertissement(s) supprime(s) pour ' + m.user.tag + '.' };
    },
  },
  {
    name: 'modstats',
    category: M,
    description: 'Statistiques de modération du serveur.',
    permission: PermissionFlagsBits.ModerateMembers,
    run: async (ctx) => {
      if (!ctx.guild) return { title: 'Serveur seulement' };
      const rows = await prisma.sanction.groupBy({ by: ['type'], where: { botId: ctx.botId, guildId: ctx.guild.id }, _count: { type: true } }).catch(() => []);
      if (!rows.length) return { title: 'Aucune sanction', description: 'Rien a afficher.' };
      return { title: 'Moderation', description: rows.map((r: any) => r.type + ' : ' + r._count.type).join(' | ') };
    },
  },
);
