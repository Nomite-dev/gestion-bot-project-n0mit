import { PermissionFlagsBits } from 'discord.js';
import { prisma } from '@nomite/database';
import type { Command, Ctx, EmbedSpec } from './commands';
import { buildSetupGuide, normalizeLocale, translate, uxTitle } from '@nomite/core';
import { formatConnectors } from './connector-display';
import { maskLicenceKey } from './licence-admin';
import { buildDiagnosticV2Text, buildStatisticsV2Text } from './diagnostics-v2';
import { buildAntiraidStateV2Text, buildAutomodStateV2Text } from './moderation-v2';
import { buildModmailV2Text, buildOpenTicketsV2Text, buildTicketsPanelV2Text } from './tickets-v2';
import { buildChannelListV2Text, buildJournalTestV2Text, buildRoleListV2Text, buildWelcomeTestV2Text, buildWelcomeV2Text } from './structure-v2';
import { attemptDiscordAction, clipActionText, failureEmbed, successEmbed } from './action-feedback';
import { boundedNotice, storageFailureEmbed } from './command-quality';
import { buildForbiddenWordsEmbed, buildOpenTicketsEmbed, buildRecentSanctionsEmbed, OPEN_TICKETS_LIMIT, RECENT_SANCTIONS_LIMIT } from './command-quality-lot2';
import { boundEmbedSpec, buildLicenceInfoEmbed, buildShopAddedEmbed, buildWelcomeTestEmbed, parseRoleColor, parseShopItemInput, renderWelcomeMessage, SHOP_MAX_ITEMS } from './command-quality-lot3';

const U = 'Outils';
const S = 'Serveur';
const ME = 'Membres';
const MO = 'Moderation';
const AD = 'Administration';
const J = 'Jeux';
const AC = 'Activite';
const TI = 'Tickets';
const AUTO = 'Automod';

type Args = { args: string[] };
const text = (ctx: Args) => ctx.args.join(' ').trim();
const num = (ctx: Args, i = 0) => {
  const v = ctx.args[i];
  const n = Number(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
};
const cut = (s: string, max = 900) => (s.length > max ? s.slice(0, max) + ' ...' : s);
const guild = (ctx: Ctx) => ctx.guild as any;
const member = (ctx: Ctx) => ctx.member as any;

const OUT: Command[] = [];
function add(name: string, category: string, description: string, run: Command['run'], opts: Partial<Command> = {}) {
  OUT.push({ name, category, description, run, ...opts });
}

/* ---------------- conversions ---------------- */
const CONV: Array<[string, string, string, number, string]> = [
  ['celsius-fahrenheit', 'C vers F', 'Convertit des degrés Celsius en Fahrenheit.', 9 / 5, ' F'],
  ['fahrenheit-celsius', 'F vers C', 'Convertit des degrés Fahrenheit en Celsius.', 5 / 9, ' C'],
  ['km-miles', 'km vers miles', 'Convertit des kilomètrès en miles.', 0.621371, ' miles'],
  ['miles-km', 'miles vers km', 'Convertit des miles en kilomètrès.', 1.609344, ' km'],
  ['kg-livres', 'kg vers livres', 'Convertit des kilos en livres.', 2.204623, ' lb'],
  ['livres-kg', 'livres vers kg', 'Convertit des livres en kilos.', 0.453592, ' kg'],
  ['cm-pouces', 'cm vers pouces', 'Convertit des centimetres en pouces.', 0.393701, ' in'],
  ['pouces-cm', 'pouces vers cm', 'Convertit des pouces en centimetres.', 2.54, ' cm'],
  ['metres-pieds', 'm vers pieds', 'Convertit des mètrès en pieds.', 3.28084, ' ft'],
  ['pieds-metres', 'pieds vers m', 'Convertit des pieds en mètrès.', 0.3048, ' m'],
  ['litres-gallons', 'L vers gal', 'Convertit des litres en gallons US.', 0.264172, ' gal'],
  ['gallons-litres', 'gal vers L', 'Convertit des gallons US en litres.', 3.785412, ' L'],
  ['kmh-mph', 'km/h vers mph', 'Convertit des km/h en miles par heure.', 0.621371, ' mph'],
  ['mph-kmh', 'mph vers km/h', 'Convertit des miles par heure en km/h.', 1.609344, ' km/h'],
  ['m2-pieds2', 'm2 vers ft2', 'Convertit des mètrès carres en pieds carres.', 10.7639, ' ft2'],
  ['pieds2-m2', 'ft2 vers m2', 'Convertit des pieds carres en mètrès carres.', 0.092903, ' m2'],
  ['hectares-acres', 'ha vers acres', 'Convertit des hectares en acres.', 2.471054, ' acres'],
  ['acres-hectares', 'acres vers ha', 'Convertit des acres en hectares.', 0.404686, ' ha'],
  ['grammes-onces', 'g vers oz', 'Convertit des grammes en onces.', 0.035274, ' oz'],
  ['onces-grammes', 'oz vers g', 'Convertit des onces en grammes.', 28.3495, ' g'],
  ['minutes-heures', 'min vers h', 'Convertit des minutes en heures.', 1 / 60, ' h'],
  ['heures-minutes', 'h vers min', 'Convertit des heures en minutes.', 60, ' min'],
  ['jours-heures', 'j vers h', 'Convertit des jours en heures.', 24, ' h'],
  ['semaines-jours', 'sem vers j', 'Convertit des semaines en jours.', 7, ' j'],
  ['mois-jours', 'mois vers j', 'Convertit des mois moyens en jours.', 30.4375, ' j'],
  ['ans-jours', 'ans vers j', 'Convertit des années en jours.', 365.25, ' j'],
  ['noeuds-kmh', 'noeuds vers km/h', 'Convertit des noeuds en km/h.', 1.852, ' km/h'],
  ['octets-ko', 'o vers Ko', 'Convertit des octets en kilooctets.', 1 / 1024, ' Ko'],
  ['ko-mo', 'Ko vers Mo', 'Convertit des kilooctets en megaoctets.', 1 / 1024, ' Mo'],
  ['mo-go', 'Mo vers Go', 'Convertit des megaoctets en gigaoctets.', 1 / 1024, ' Go'],
];
for (const [name, titre, desc, factor, unit] of CONV) {
  add(name, U, desc, async (ctx) => {
    const n = num(ctx);
    if (!Number.isFinite(n)) return { title: 'Valeur manquante', description: 'Exemple : !' + name + ' 42' };
    return { title: titre, description: n + ' donne ' + Math.round(n * factor * 1000) / 1000 + unit };
  }, { options: [{ name: 'valeur', description: 'Valeur a convertir', type: 'string', required: true }] });
}

/* ---------------- texte ---------------- */
const TXT: Array<[string, string, (s: string) => string]> = [
  ['majuscule', 'Passe un texte en majuscules.', (s) => s.toUpperCase()],
  ['minuscule', 'Passe un texte en minuscules.', (s) => s.toLowerCase()],
  ['retourne', 'Ecirt un texte a l envers.', (s) => Array.from(s).reverse().join('')],
  ['maj-initiale', 'Met une majuscule a chaque mot.', (s) => s.replace(/\S+/g, (w) => (w[0] ?? '').toUpperCase() + w.slice(1).toLowerCase())],
  ['url-slug', 'Transforme un titre en lien propre.', (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')],
  ['compte-mots', 'Compte les mots et caractères.', (s) => (s.trim().match(/\S+/g) || []).length + ' mots, ' + s.length + ' caractères'],
  ['compte-voyelles', 'Compte les voyelles.', (s) => (s.match(/[aeiouyàâéêëîïôöùûü]/gi) || []).length + ' voyelles'],
  ['palindrome', 'Verifie si le texte se lit dans les deux sens.', (s) => { const c = s.toLowerCase().replace(/[^a-z0-9]/g, ''); return c === Array.from(c).reverse().join('') ? 'Oui, palindrome.' : 'Non, pas un palindrome.'; }],
  ['lettres-triees', 'Trie les lettres.', (s) => Array.from(s).sort().join('')],
  ['sans-doublons', 'Supprime les lettres repetees.', (s) => Array.from(new Set(Array.from(s))).join('')],
  ['codes-ascii', 'Donne le code de chaque caractère.', (s) => Array.from(s).map((c) => c.charCodeAt(0)).join(' ')],
  ['en-binaire', 'Convertit un texte en binaire.', (s) => Array.from(s).map((c) => c.charCodeAt(0).toString(2).padStart(8, '0')).join(' ')],
  ['en-hexa', 'Convertit un texte en hexadecimal.', (s) => Array.from(s).map((c) => c.charCodeAt(0).toString(16)).join(' ')],
  ['rot13', 'Chiffre un texte en ROT13.', (s) => s.replace(/[a-z]/gi, (c) => String.fromCharCode((c <= 'Z' ? 90 : 122) >= c.charCodeAt(0) + 13 ? c.charCodeAt(0) + 13 : c.charCodeAt(0) - 13))],
  ['base64-encode', 'Encode un texte en base64.', (s) => Buffer.from(s, 'utf8').toString('base64')],
  ['base64-decode', 'Decode un texte base64.', (s) => Buffer.from(s, 'base64').toString('utf8')],
  ['morse', 'Convertit en morse.', (s) => Array.from(s.toLowerCase()).map((c) => ({ a: '.-', b: '-...', c: '-.-.', d: '-..', e: '.', f: '..-.', g: '--.', h: '....', i: '..', j: '.---', k: '-.-', l: '.-..', m: '--', n: '-.', o: '---', p: '.--.', q: '--.-', r: '.-.', s: '...', t: '-', u: '..-', v: '...-', w: '.--', x: '-..-', y: '-.--', z: '--..', ' ': '/' } as Record<string, string>)[c] ?? c).join(' ')],
  ['inverse-mots', 'Inverse l ordre des mots.', (s) => s.split(/\s+/).reverse().join(' ')],
  ['initiale-mots', 'Garde l initiale de chaque mot.', (s) => s.split(/\s+/).map((w) => (w[0] ?? '').toUpperCase()).join('')],
  ['sans-espaces', 'Supprime tous les espaces.', (s) => s.replace(/\s+/g, '')],
  ['espaces-simples', 'Remplace les espaces multiples.', (s) => s.replace(/\s+/g, ' ').trim()],
  ['cite', 'Met le texte entre guillemets.', (s) => '"' + s + '"'],
  ['barre', 'Barre le texte.', (s) => s.split('').map((c) => c + '\u0336').join('')],
  ['souligne', 'Souligne le texte.', (s) => s.split('').map((c) => c + '\u0332').join('')],
  ['camel', 'Met le texte en camelCase.', (s) => s.toLowerCase().replace(/[^a-z0-9]+(.)/g, (_, c) => c.toUpperCase())],
  ['snake', 'Met le texte en snake_case.', (s) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_')],
  ['kebab', 'Met le texte en kebab-case.', (s) => s.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-')],
  ['repetition', 'Repete un texte.', (s) => { const p = s.split(' '); const n = Math.min(20, Math.max(1, Number(p.shift()) || 3)); return Array(n).fill(p.join(' ')).join(' '); }],
  ['lorem', 'Genere du faux texte.', (s) => { const n = Math.min(200, Math.max(1, Number(s) || 30)); const w = 'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore'.split(' '); return Array.from({ length: n }, (_, i) => w[i % w.length]).join(' '); }],
];
for (const [name, desc, f] of TXT) {
  add(name, U, desc, async (ctx) => {
    const v = text(ctx);
    if (!v) return { title: 'Texte manquant', description: 'Ecris un texte après la commande.' };
    try { return { title: name, description: cut(f(v)) }; }
    catch { return { title: 'Texte non traite', description: 'Essaie avec un texte plus simple.' }; }
  }, { options: [{ name: 'texte', description: 'Texte a traiter', type: 'string', required: true }] });
}

/* ---------------- aléatoire et jeux ---------------- */
const rnd = (n: number) => Math.floor(Math.random() * n);
add('de', J, 'Lance un de a six faces.', async () => ({ title: 'De', description: 'Tu obtiens ' + (1 + rnd(6)) + '.' }));
add('de20', J, 'Lance un de a vingt faces.', async () => ({ title: 'De 20', description: 'Tu obtiens ' + (1 + rnd(20)) + '.' }));
add('piece', J, 'Lance une piece.', async () => ({ title: 'Piece', description: rnd(2) ? 'Pile.' : 'Face.' }));
add('nombre', J, 'Tire un nombre entre deux bornes.', async (ctx) => {
  const a = Math.min(num(ctx, 0), num(ctx, 1)); const b = Math.max(num(ctx, 0), num(ctx, 1));
  if (!Number.isFinite(a) || !Number.isFinite(b)) return { title: 'Bornes manquantes', description: 'Exemple : !nombre 1 100' };
  return { title: 'Nombre', description: String(a + rnd(Math.max(1, Math.floor(b - a) + 1))) };
});
add('choix', J, 'Choisit une option au hasard.', async (ctx) => {
  const o = text(ctx).split(/[|;]/).map((x) => x.trim()).filter(Boolean);
  if (o.length < 2) return { title: 'Deux options minimum', description: 'Separe les options par une barre : !choix pizza | sushi' };
  return { title: 'Choix', description: o[rnd(o.length)] };
});
add('melange', J, 'Melange une liste.', async (ctx) => {
  const o = text(ctx).split(/[|;]/).map((x) => x.trim()).filter(Boolean);
  if (o.length < 2) return { title: 'Liste trop courte', description: 'Separe les elements par une barre.' };
  for (let i = o.length - 1; i > 0; i--) { const j = rnd(i + 1); [o[i], o[j]] = [o[j]!, o[i]!]; }
  return { title: 'Liste melangee', description: o.join(' - ') };
});
add('equipe', J, 'Sépare une liste en deux équipes.', async (ctx) => {
  const o = text(ctx).split(/[|;]/).map((x) => x.trim()).filter(Boolean);
  if (o.length < 2) return { title: 'Liste trop courte', description: 'Separe les joueurs par une barre.' };
  for (let i = o.length - 1; i > 0; i--) { const j = rnd(i + 1); [o[i], o[j]] = [o[j]!, o[i]!]; }
  const mid = Math.ceil(o.length / 2);
  return { title: 'Equipes', description: 'Equipe 1 : ' + o.slice(0, mid).join(', ') + '\nEquipe 2 : ' + o.slice(mid).join(', ') || '-' };
});
add('carte', J, 'Tire une carte.', async () => {
  const v = ['As', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'Valet', 'Dame', 'Roi'];
  const c = ['coeur', 'carreau', 'trefle', 'pique'];
  return { title: 'Carte', description: v[rnd(13)] + ' de ' + c[rnd(4)] + '.' };
});
add('loto', J, 'Tire six numeros au hasard.', async () => {
  const p = new Set<number>(); while (p.size < 6) p.add(1 + rnd(49));
  return { title: 'Loto', description: [...p].sort((a, b) => a - b).join(' - ') };
});
add('pfc', J, 'Pierre, feuille, ciseaux contre le bot.', async (ctx) => {
  const m = (ctx.args[0] || '').toLowerCase();
  const opts = ['pierre', 'feuille', 'ciseaux']; const b = opts[rnd(3)]!;
  if (!opts.includes(m)) return { title: 'Choisis', description: 'pierre, feuille ou ciseaux.' };
  const win = (m === 'pierre' && b === 'ciseaux') || (m === 'feuille' && b === 'pierre') || (m === 'ciseaux' && b === 'feuille');
  return { title: m + ' contre ' + b, description: m === b ? 'Egalite.' : win ? 'Tu gagnes.' : 'Le bot gagne.' };
});
add('pile-face', J, 'Alias de la piece.', async () => ({ title: 'Piece', description: rnd(2) ? 'Pile.' : 'Face.' }));
add('des', J, 'Lance deux des.', async () => { const a = 1 + rnd(6), b = 1 + rnd(6); return { title: 'Deux des', description: a + ' et ' + b + ' (total ' + (a + b) + ')' }; });
add('roue', J, 'Tourne une roue de couleurs.', async () => ({ title: 'Roue', description: ['rouge', 'orange', 'jaune', 'vert', 'bleu', 'violet'][rnd(6)] + '.' }));
add('devine', J, 'Le bot devine un nombre entre 1 et 10.', async () => ({ title: 'Devine', description: 'Je pense a ' + (1 + rnd(10)) + '.' }));
add('citation', J, 'Affiche une citation.', async () => ({ title: 'Citation', description: ['Le succes est la somme de petits efforts repetes.', 'Ce qui compte ne peut pas toujours etre compte.', 'La simplicite est la sophistication supreme.', 'Un long voyage commence par un premier pas.'][rnd(4)] }));
add('horoscope', J, 'Horoscope du jour, pour rire.', async () => ({ title: 'Horoscope', description: 'Les astres disent : ' + ['journee productive', 'attention aux details', 'bonne nouvelle en vue', 'prends ton temps', 'excellente humeur'][rnd(5)] + '.' }));
add('blague', J, 'Raconte une blague courte.', async () => ({ title: 'Blague', description: ['Pourquoi les plongeurs plongent-ils en arriere ? Sinon ils tombent dans le bateau.', 'Que dit un ordinateur qui a froid ? J ai ferme mes fenetres.', 'Un mur et une porte discutent : la porte trouve le mur très ferme.'][rnd(3)] }));
add('8ball', J, 'Repond a une question fermee.', async (ctx) => {
  if (!text(ctx)) return { title: 'Pose une question', description: 'Exemple : !8ball vais-je gagner ?' };
  return { title: 'Reponse', description: ['Oui.', 'Non.', 'Peut-etre.', 'Sans aucun doute.', 'Je ne pense pas.', 'Demande plus tard.'][rnd(6)] };
});

/* ---------------- infos serveur et bot ---------------- */
add('serveurinfo', S, 'Fiche complete du serveur.', async (ctx) => {
  const g = guild(ctx); if (!g) return { title: 'Serveur uniquement', description: 'A utiliser dans un serveur.' };
  return { title: g.name, description: 'Identifiant ' + g.id, fields: [
    { name: 'Membres', value: String(g.memberCount), inline: true },
    { name: 'Proprietaire', value: '<@' + g.ownerId + '>', inline: true },
    { name: 'Salons', value: String(g.channels.cache.size), inline: true },
    { name: 'Roles', value: String(g.roles.cache.size), inline: true },
    { name: 'Boosts', value: g.premiumSubscriptionCount + ' (niveau ' + g.premiumTier + ')', inline: true },
    { name: 'Cree le', value: new Date(g.createdTimestamp).toLocaleDateString('fr-FR'), inline: true },
  ] };
});
add('membres', S, 'Nombre de membres du serveur.', async (ctx) => { const g = guild(ctx); return g ? { title: 'Membres', description: g.memberCount + ' membres sur ' + g.name } : { title: 'Serveur uniquement', description: '-' }; });
add('boosts', S, 'Etat des boosts du serveur.', async (ctx) => { const g = guild(ctx); return g ? { title: 'Boosts', description: g.premiumSubscriptionCount + ' boosts, niveau ' + g.premiumTier } : { title: 'Serveur uniquement', description: '-' }; });
add('proprietaire', S, 'Donne le propriétaire du serveur.', async (ctx) => { const g = guild(ctx); return g ? { title: 'Proprietaire', description: '<@' + g.ownerId + '>' } : { title: 'Serveur uniquement', description: '-' }; });
add('salons', S, 'Liste les salons textuels.', async (ctx) => {
  const g = guild(ctx); if (!g) return { title: 'Serveur uniquement', description: '-' };
  const textuels = [...g.channels.cache.values()].filter((x: any) => x.type === 0);
  const c = textuels.slice(0, 40).map((x: any) => '<#' + x.id + '>');
  return { title: 'Salons', description: cut(c.join(' ')) || 'Aucun salon textuel.', v2Text: buildChannelListV2Text({ kind: 'textuels', entries: c, total: textuels.length }) };
});
add('salonsvocaux', S, 'Liste les salons vocaux.', async (ctx) => {
  const g = guild(ctx); if (!g) return { title: 'Serveur uniquement', description: '-' };
  const c = [...g.channels.cache.values()].filter((x: any) => x.type === 2).map((x: any) => x.name);
  return { title: 'Salons vocaux', description: cut(c.join(', ')) || 'Aucun salon vocal.', v2Text: buildChannelListV2Text({ kind: 'vocaux', entries: c, total: c.length }) };
});
add('liste-roles', S, 'Liste les rôles du serveur.', async (ctx) => {
  const g = guild(ctx); if (!g) return { title: 'Serveur uniquement', description: '-' };
  const all = [...g.roles.cache.values()].filter((x: any) => x.name !== '@everyone').sort((a: any, b: any) => b.position - a.position);
  const r = all.slice(0, 40).map((x: any) => x.name);
  return { title: 'Roles', description: cut(r.join(', ')) || 'Aucun role.', v2Text: buildRoleListV2Text(all.slice(0, 40).map((x: any) => ({ name: x.name, members: x.members?.size ?? 0 })), all.length) };
});
add('emojis', S, 'Liste les emojis du serveur.', async (ctx) => {
  const g = guild(ctx); if (!g) return { title: 'Serveur uniquement', description: '-' };
  const e = [...g.emojis.cache.values()].slice(0, 30).map((x: any) => x.toString());
  return { title: 'Emojis', description: e.join(' ') || 'Aucun emoji.' };
});
add('mesdroits', ME, 'Affiche tes permissions dans ce salon.', async (ctx) => {
  const m = member(ctx); if (!m) return { title: 'Serveur uniquement', description: '-' };
  const p = m.permissions.toArray().slice(0, 40).join(', ');
  return { title: 'Tes droits', description: cut(p) || 'Aucune permission particuliere.' };
});
add('monid', ME, 'Donne ton identifiant Discord.', async (ctx) => ({ title: 'Ton identifiant', description: ctx.member ? (ctx.member as any).id : 'inconnu' }));
add('monavatar', ME, 'Affiche ton avatar.', async (ctx) => {
  const m = member(ctx); if (!m) return { title: 'Serveur uniquement', description: '-' };
  return { title: 'Ton avatar', description: m.user.displayAvatarURL({ size: 512 }) };
});
add('botinfo', S, 'Etat du bot qui te repond.', async (ctx) => ({ title: ctx.botName, description: 'Plan ' + ctx.plan, fields: [
  { name: 'Serveurs', value: String(ctx.guildCount), inline: true },
  { name: 'Ping', value: ctx.pingMs + ' ms', inline: true },
  { name: 'Uptime', value: Math.round(ctx.uptimeSec / 60) + ' min', inline: true },
] }));
add('uptime', S, 'Depuis combien de temps le bot tourne.', async (ctx) => ({ title: 'Uptime', description: Math.round(ctx.uptimeSec / 60) + ' minutes.' }));
add('latence', S, 'Latence actuelle du bot.', async (ctx) => ({ title: 'Latence', description: ctx.pingMs + ' ms.' }));
add('version', S, 'Version du bot, revision et nouveautes recentes.', async (ctx) => {
  const { resolveVersionSummary, buildVersionEmbed } = await import('./version-info');
  return buildVersionEmbed(await resolveVersionSummary(), ctx);
}, { alias: ['nouveautes'], options: [] });
add('heure', U, 'Heure du serveur.', async () => ({ title: 'Heure', description: new Date().toLocaleTimeString('fr-FR') }));
add('date', U, 'Date du jour.', async () => ({ title: 'Date', description: new Date().toLocaleDateString('fr-FR', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }) }));
add('timestamp', U, 'Convertit une date en timestamp Discord.', async (ctx) => {
  const t = Date.parse(text(ctx));
  if (!Number.isFinite(t)) return { title: 'Date invalide', description: 'Exemple : !timestamp 2026-12-25' };
  return { title: 'Timestamp', description: '<t:' + Math.floor(t / 1000) + ':F>' };
});
add('id-depuis-date', U, 'Donne l identifiant Discord d une date approximative.', async (ctx) => {
  const t = Date.parse(text(ctx)); if (!Number.isFinite(t)) return { title: 'Date invalide', description: 'Exemple : !id-depuis-date 2025-01-01' };
  return { title: 'Identifiant approximatif', description: String(Math.floor((t - 1420070400000) * 4194304)) };
});

/* ---------------- calculs et finances ---------------- */
add('calc', U, 'Calcule une expression simple.', async (ctx) => {
  const e = text(ctx).replace(/[^0-9+\-*/().,% ]/g, '').replace(/,/g, '.');
  if (!e) return { title: 'Expression manquante', description: 'Exemple : !calc (2+3)*4' };
  try {
    // eslint-disable-next-line no-new-func
    const v = Function('"use strict";return (' + e + ')')();
    return { title: 'Resultat', description: e + ' = ' + v };
  } catch { return { title: 'Expression invalide', description: 'Verifie les parentheses et les operateurs.' }; }
});
add('moyenne', U, 'Moyenne d une liste de nombres.', async (ctx) => {
  const a = ctx.args.map((x) => Number(x.replace(',', '.'))).filter(Number.isFinite);
  if (!a.length) return { title: 'Nombres manquants', description: 'Exemple : !moyenne 12 15 9' };
  return { title: 'Moyenne', description: String(Math.round((a.reduce((x, y) => x + y, 0) / a.length) * 100) / 100) };
});
add('somme', U, 'Somme d une liste de nombres.', async (ctx) => {
  const a = ctx.args.map((x) => Number(x.replace(',', '.'))).filter(Number.isFinite);
  if (!a.length) return { title: 'Nombres manquants', description: 'Exemple : !somme 10 20 30' };
  return { title: 'Somme', description: String(a.reduce((x, y) => x + y, 0)) };
});
add('pourcentage', U, 'Calcule un pourcentage.', async (ctx) => {
  const a = num(ctx, 0), b = num(ctx, 1);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b === 0) return { title: 'Valeurs manquantes', description: 'Exemple : !pourcentage 25 200' };
  return { title: 'Pourcentage', description: a + ' represente ' + Math.round((a / b) * 10000) / 100 + ' % de ' + b };
});
add('tva', U, 'Ajoute la TVA a un prix.', async (ctx) => {
  const a = num(ctx), r = Number.isFinite(num(ctx, 1)) ? num(ctx, 1) : 20;
  if (!Number.isFinite(a)) return { title: 'Prix manquant', description: 'Exemple : !tva 100 20' };
  return { title: 'Prix TTC', description: Math.round(a * (1 + r / 100) * 100) / 100 + ' (TVA ' + r + ' %)' };
});
add('imc', U, 'Calcule l indice de masse corporelle.', async (ctx) => {
  const p = num(ctx, 0), t = num(ctx, 1);
  if (!Number.isFinite(p) || !Number.isFinite(t) || t <= 0) return { title: 'Valeurs manquantes', description: 'Exemple : !imc 70 175' };
  const imc = p / ((t / 100) ** 2);
  return { title: 'IMC', description: Math.round(imc * 10) / 10 + ' (' + (imc < 18.5 ? 'maigreur' : imc < 25 ? 'normal' : imc < 30 ? 'surpoids' : 'obesite') + ')' };
});
add('age', U, 'Calcule un age a partir d une date.', async (ctx) => {
  const t = Date.parse(text(ctx)); if (!Number.isFinite(t)) return { title: 'Date invalide', description: 'Exemple : !age 2000-05-12' };
  const d = new Date(); let a = d.getFullYear() - new Date(t).getFullYear();
  const m = d.getMonth() - new Date(t).getMonth(); if (m < 0 || (m === 0 && d.getDate() < new Date(t).getDate())) a--;
  return { title: 'Age', description: a + ' ans.' };
});
add('jours-entre', U, 'Nombre de jours entre deux dates.', async (ctx) => {
  const a = Date.parse(ctx.args[0] || ''), b = Date.parse(ctx.args[1] || '');
  if (!Number.isFinite(a) || !Number.isFinite(b)) return { title: 'Dates invalides', description: 'Exemple : !jours-entre 2026-01-01 2026-12-25' };
  return { title: 'Jours', description: Math.round(Math.abs(b - a) / 86400000) + ' jours.' };
});
add('compte-a-rebours', U, 'Compte les jours avant une date.', async (ctx) => {
  const t = Date.parse(text(ctx)); if (!Number.isFinite(t)) return { title: 'Date invalide', description: 'Exemple : !compte-a-rebours 2026-12-25' };
  const d = Math.ceil((t - Date.now()) / 86400000);
  return { title: 'Compte a rebours', description: d >= 0 ? d + ' jours restants.' : Math.abs(d) + ' jours passes.' };
});
add('arrondi', U, 'Arrondit un nombre.', async (ctx) => {
  const a = num(ctx, 0), d = Number.isFinite(num(ctx, 1)) ? num(ctx, 1) : 0;
  if (!Number.isFinite(a)) return { title: 'Nombre manquant', description: 'Exemple : !arrondi 12.3456 2' };
  return { title: 'Arrondi', description: String(Math.round(a * 10 ** d) / 10 ** d) };
});
add('mot-de-passe', U, 'Genere un mot de passe solide.', async (ctx) => {
  const n = Math.min(64, Math.max(8, Number(ctx.args[0]) || 16));
  const chars = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%&*';
  return { title: 'Mot de passe', description: Array.from({ length: n }, () => chars[rnd(chars.length)]).join('') };
});

/* ---------------- moderation ---------------- */
const perm = PermissionFlagsBits;
async function targetMember(ctx: Ctx) {
  const g = guild(ctx); if (!g) return null;
  const raw = (ctx.args[0] || '').replace(/[<@!>]/g, '');
  if (!raw) return null;
  return g.members.fetch(raw).catch(() => null);
}
async function sanction(ctx: Ctx, type: string, reason: string) {
  const m = await targetMember(ctx);
  const g = guild(ctx);
  if (!m || !g) return { title: 'Membre introuvable', description: 'Mentionne un membre ou colle son identifiant.' } as EmbedSpec;
  const row = await prisma.sanction.create({ data: { botId: ctx.botId, guildId: g.id, userId: m.id, moderatorId: ctx.member?.id ?? 'inconnu', type, reason } }).catch(() => null);
  return { title: 'Sanction enregistree', description: type + ' pour ' + m.user.tag + (reason ? ' : ' + reason : '') + (row && (row as any).caseNumber ? ' · cas #' + (row as any).caseNumber : '') } as EmbedSpec;
}
add('avertir2', MO, 'Avertit un membre et l enregistre au dossier.', async (ctx) => {
  const m = await targetMember(ctx);
  if (!m) return { title: 'Membre introuvable', description: 'Mentionne un membre.' };
  await sanction(ctx, 'avertissement', ctx.args.slice(1).join(' '));
  await m.send('Tu as recu un avertissement sur ' + guild(ctx).name + (ctx.args.slice(1).join(' ') ? ' : ' + ctx.args.slice(1).join(' ') : '')).catch(() => {});
  return { title: 'Avertissement', description: m.user.tag + ' a ete averti.' };
}, { permission: perm.ModerateMembers, options: [{ name: 'membre', description: 'Membre vise', type: 'member', required: true }] });
add('dossier', MO, 'Affiche le dossier de sanctions d un membre.', async (ctx) => {
  const m = await targetMember(ctx); if (!m) return { title: 'Membre introuvable', description: 'Mentionne un membre.' };
  const rows = await prisma.sanction.findMany({ where: { botId: ctx.botId, guildId: guild(ctx).id, userId: m.id }, orderBy: { createdAt: 'desc' }, take: 20 }).catch(() => []);
  if (!rows.length) return { title: 'Dossier de ' + m.user.tag, description: 'Aucune sanction enregistree.' };
  return { title: 'Dossier de ' + m.user.tag, description: rows.map((r) => '#' + ((r as any).caseNumber ?? '?') + ' - ' + new Date(r.createdAt).toLocaleDateString('fr-FR') + ' - ' + r.type + (r.reason ? ' : ' + r.reason : '')).join('\n') };
});
add('sanctions-recentes', MO, 'Dernieres sanctions du serveur.', async (ctx) => {
  const g = guild(ctx);
  if (!g) return boundedNotice('Serveur uniquement', 'Affiche les sanctions récentes depuis un serveur.');
  const where = { botId: ctx.botId, guildId: g.id };
  const loaded = await attemptDiscordAction(async () => {
    const [rows, total] = await Promise.all([
      prisma.sanction.findMany({ where, orderBy: { createdAt: 'desc' }, take: RECENT_SANCTIONS_LIMIT }),
      prisma.sanction.count({ where }),
    ]);
    return { rows, total };
  });
  if (!loaded.ok) return storageFailureEmbed('Sanctions récentes indisponibles', 'La lecture des sanctions a échoué. Réessaie dans un instant.');
  return buildRecentSanctionsEmbed(loaded.value.rows, loaded.value.total);
}, { alias: ['dernieres-sanctions'] });
add('renvoyer', MO, 'Expulse un membre.', async (ctx) => {
  const m = await targetMember(ctx); if (!m) return failureEmbed('Expulsion impossible', { code: 10007 }, { action: 'Expulser' });
  const reason = ctx.args.slice(1).join(' ') || 'Expulsion';
  const res = await attemptDiscordAction(() => m.kick(reason));
  if (!res.ok) return failureEmbed('Expulsion impossible', res.error, { action: 'Expulser', target: m.user?.tag });
  await sanction(ctx, 'expulsion', reason);
  return successEmbed('Membre expulse', m.user.tag + ' a ete expulse.', [{ name: 'Raison', value: reason, inline: false }]);
}, { permission: perm.KickMembers });
add('bannir', MO, 'Bannit un membre.', async (ctx) => {
  const m = await targetMember(ctx); if (!m) return failureEmbed('Bannissement impossible', { code: 10007 }, { action: 'Bannir' });
  const reason = ctx.args.slice(1).join(' ') || 'Bannissement';
  const res = await attemptDiscordAction(() => m.ban({ reason }));
  if (!res.ok) return failureEmbed('Bannissement impossible', res.error, { action: 'Bannir', target: m.user?.tag });
  await sanction(ctx, 'bannissement', reason);
  return successEmbed('Membre banni', m.user.tag + ' a ete banni.', [{ name: 'Raison', value: reason, inline: false }]);
}, { permission: perm.BanMembers });
add('debannir', MO, 'Retire un bannissement par identifiant.', async (ctx) => {
  const g = guild(ctx); const id = (ctx.args[0] || '').replace(/[<@!>]/g, '');
  if (!g) return { title: 'Serveur uniquement', description: 'Utilise cette commande dans un serveur.' };
  if (!id) return { title: 'Identifiant manquant', description: 'Colle l identifiant du membre a debannir.' };
  const reason = ctx.args.slice(1).join(' ') || 'Debannissement';
  const res = await attemptDiscordAction(() => g.bans.remove(id, reason));
  if (!res.ok) return failureEmbed('Debannissement impossible', res.error, { action: 'Debannir', target: id });
  return successEmbed('Membre debanni', 'Identifiant ' + id + ' debanni.', [{ name: 'Raison', value: reason, inline: false }]);
}, { permission: perm.BanMembers });
add('exclusion-temp', MO, 'Exclut temporairement un membre.', async (ctx) => {
  const m = await targetMember(ctx); const min = Math.min(40320, Math.max(1, num(ctx, 1) || 60));
  if (!m) return failureEmbed('Exclusion impossible', { code: 10007 }, { action: 'Exclure temporairement' });
  const reason = ctx.args.slice(2).join(' ') || 'Exclusion temporaire';
  const res = await attemptDiscordAction(() => m.timeout(min * 60000, reason));
  if (!res.ok) return failureEmbed('Exclusion impossible', res.error, { action: 'Exclure temporairement', target: m.user?.tag });
  await sanction(ctx, 'exclusion ' + min + ' min', reason);
  return successEmbed('Exclusion temporaire', m.user.tag + ' exclu ' + min + ' minutes.', [{ name: 'Fin', value: '<t:' + Math.floor(Date.now() / 1000 + min * 60) + ':R>', inline: true }, { name: 'Raison', value: reason, inline: false }]);
}, { permission: perm.ModerateMembers });
add('fin-exclusion', MO, 'Retire une exclusion temporaire.', async (ctx) => {
  const m = await targetMember(ctx); if (!m) return failureEmbed('Retrait impossible', { code: 10007 }, { action: 'Retirer l exclusion' });
  const res = await attemptDiscordAction(() => m.timeout(null));
  if (!res.ok) return failureEmbed('Retrait impossible', res.error, { action: 'Retirer l exclusion', target: m.user?.tag });
  return successEmbed('Exclusion retiree', m.user.tag + ' peut de nouveau parler.');
}, { permission: perm.ModerateMembers });
add('nettoyer', MO, 'Supprime des messages.', async (ctx) => {
  const n = Math.min(100, Math.max(1, num(ctx) || 10)); const ch = ctx.channelId;
  const g = guild(ctx); if (!g) return { title: 'Serveur uniquement', description: '-' };
  const c = g.channels.cache.get(ch); if (!c) return { title: 'Salon introuvable', description: '-' };
  const d = await c.bulkDelete(n, true).catch(() => null);
  return { title: 'Nettoyage', description: d ? d.size + ' messages supprimes.' : 'Suppression impossible.' };
}, { permission: perm.ManageMessages });
add('mode-lent', MO, 'Regle le mode lent du salon.', async (ctx) => {
  const s = Math.min(21600, Math.max(0, num(ctx) || 0)); const c = guild(ctx)?.channels.cache.get(ctx.channelId);
  if (!c) return { title: 'Salon introuvable', description: '-' };
  await c.setRateLimitPerUser(s).catch(() => {});
  return { title: 'Mode lent', description: s ? s + ' secondes.' : 'Desactive.' };
}, { permission: perm.ManageChannels });
add('verrouiller', MO, 'Empeche les membres d ecrire.', async (ctx) => {
  const c = guild(ctx)?.channels.cache.get(ctx.channelId); if (!c) return { title: 'Salon introuvable', description: '-' };
  await c.permissionOverwrites.edit(guild(ctx).roles.everyone, { SendMessages: false }).catch(() => {});
  return { title: 'Salon verrouille', description: '<#' + c.id + '> est en lecture seule.' };
}, { permission: perm.ManageChannels });
add('deverrouiller', MO, 'Rend l ecriture aux membres.', async (ctx) => {
  const c = guild(ctx)?.channels.cache.get(ctx.channelId); if (!c) return { title: 'Salon introuvable', description: '-' };
  await c.permissionOverwrites.edit(guild(ctx).roles.everyone, { SendMessages: null }).catch(() => {});
  return { title: 'Salon deverrouille', description: '<#' + c.id + '> est de nouveau ouvert.' };
}, { permission: perm.ManageChannels });
add('masquer', MO, 'Cache le salon aux membres.', async (ctx) => {
  const c = guild(ctx)?.channels.cache.get(ctx.channelId); if (!c) return { title: 'Salon introuvable', description: '-' };
  await c.permissionOverwrites.edit(guild(ctx).roles.everyone, { ViewChannel: false }).catch(() => {});
  return { title: 'Salon masque', description: '<#' + c.id + '> n est plus visible.' };
}, { permission: perm.ManageChannels });
add('afficher', MO, 'Rend le salon visible.', async (ctx) => {
  const c = guild(ctx)?.channels.cache.get(ctx.channelId); if (!c) return { title: 'Salon introuvable', description: '-' };
  await c.permissionOverwrites.edit(guild(ctx).roles.everyone, { ViewChannel: null }).catch(() => {});
  return { title: 'Salon visible', description: '<#' + c.id + '> est de nouveau visible.' };
}, { permission: perm.ManageChannels });

/* ---------------- administration ---------------- */
add('creer-role', AD, 'Crée un rôle.', async (ctx) => {
  const name = ctx.args.join(' ').trim(); if (!name) return { title: 'Nom manquant', description: 'Exemple : !creer-role Modere' };
  const r = await guild(ctx).roles.create({ name, reason: 'Creation depuis ' + ctx.botName }).catch(() => null);
  return r ? { title: 'Role cree', description: r.name + ' (' + r.id + ')' } : { title: 'Creation impossible', description: 'Verifie mes droits.' };
}, { permission: perm.ManageRoles });
add('supprimer-role', AD, 'Supprime un rôle.', async (ctx) => {
  const name = ctx.args.join(' ').trim(); const g = guild(ctx);
  const r = [...g.roles.cache.values()].find((x: any) => x.name.toLowerCase() === name.toLowerCase());
  if (!r) return { title: 'Role introuvable', description: 'Donne son nom exact.' };
  await r.delete().catch(() => {});
  return { title: 'Role supprime', description: name };
}, { permission: perm.ManageRoles, options: [{ name: 'role', description: 'Nom du rôle à supprimer', type: 'string', required: true, autocomplete: true }] });
add('couleur-role', AD, 'Change la couleur d\'un rôle.', async (ctx) => {
  const g = guild(ctx);
  if (!g) return boundedNotice('Serveur uniquement', 'Change la couleur d un role depuis un serveur.');
  const name = (ctx.args[0] || '').trim();
  if (!name) return boundedNotice('Role manquant', 'Donne le nom exact du role en premier.');
  const parsed = parseRoleColor(ctx.args[1] || '#2f62f0');
  if (!parsed.ok) return boundedNotice('Couleur invalide', parsed.description);
  const r = [...g.roles.cache.values()].find((x: any) => x.name.toLowerCase() === name.toLowerCase());
  if (!r) return boundedNotice('Role introuvable', 'Donne le nom exact du role en premier.');
  const changed = await attemptDiscordAction(() => r.setColor(parsed.color as any));
  if (!changed.ok) return failureEmbed('Couleur impossible', changed.error, { action: 'Changer la couleur du role', target: r.name });
  return successEmbed('Couleur changee', r.name + ' en ' + parsed.color + '.', [
    { name: 'Role', value: r.name, inline: true },
    { name: 'Couleur', value: parsed.color, inline: true },
  ]);
}, { permission: perm.ManageRoles, options: [{ name: 'role', description: 'Nom du rôle à colorer', type: 'string', required: true, autocomplete: true }, { name: 'couleur', description: 'Couleur hexadécimale, par exemple #2f62f0', type: 'string', required: true }] });
add('renommer-role', AD, 'Renomme un rôle.', async (ctx) => {
  const old = ctx.args[0] || ''; const name = ctx.args.slice(1).join(' '); const g = guild(ctx);
  const r = [...g.roles.cache.values()].find((x: any) => x.name.toLowerCase() === old.toLowerCase());
  if (!r || !name) return { title: 'Parametres manquants', description: 'Exemple : !renommer-role Ancien Nouveau' };
  await r.setName(name).catch(() => {});
  return { title: 'Role renomme', description: name };
}, { permission: perm.ManageRoles, options: [{ name: 'role', description: 'Nom du rôle à renommer', type: 'string', required: true, autocomplete: true }, { name: 'nouveau', description: 'Nouveau nom du rôle', type: 'string', required: true }] });
add('creer-salon', AD, 'Crée un salon textuel.', async (ctx) => {
  const name = ctx.args.join(' ').trim(); if (!name) return { title: 'Nom manquant', description: 'Exemple : !creer-salon annonces' };
  const c = await guild(ctx).channels.create({ name, type: 0 }).catch(() => null);
  return c ? { title: 'Salon cree', description: '<#' + c.id + '>' } : { title: 'Creation impossible', description: 'Verifie mes droits.' };
}, { permission: perm.ManageChannels });
add('supprimer-salon', AD, 'Supprime le salon courant.', async (ctx) => {
  const c = guild(ctx)?.channels.cache.get(ctx.channelId);
  if (!c) return { title: 'Salon introuvable', description: '-' };
  const name = c.name; await c.delete().catch(() => {});
  return { title: 'Salon supprime', description: name };
}, { permission: perm.ManageChannels });
add('renommer-salon', AD, 'Renomme le salon courant.', async (ctx) => {
  const name = ctx.args.join(' ').trim(); const c = guild(ctx)?.channels.cache.get(ctx.channelId);
  if (!c || !name) return { title: 'Nom manquant', description: 'Exemple : !renommer-salon nouveau-nom' };
  await c.setName(name).catch(() => {});
  return { title: 'Salon renomme', description: name };
}, { permission: perm.ManageChannels });
add('sujet', AD, 'Change le sujet du salon.', async (ctx) => {
  const c = guild(ctx)?.channels.cache.get(ctx.channelId);
  if (!c) return { title: 'Salon introuvable', description: '-' };
  await c.setTopic(ctx.args.join(' ')).catch(() => {});
  return { title: 'Sujet mis a jour', description: cut(ctx.args.join(' ')) || 'vide' };
}, { permission: perm.ManageChannels });
add('pseudo', AD, 'Change le pseudo d un membre.', async (ctx) => {
  const m = await targetMember(ctx); if (!m) return { title: 'Membre introuvable', description: 'Mentionne un membre.' };
  await m.setNickname(ctx.args.slice(1).join(' ') || null).catch(() => {});
  return { title: 'Pseudo change', description: m.user.tag };
}, { permission: perm.ManageNicknames });
add('epingler', AD, 'Epingle un message par son identifiant.', async (ctx) => {
  const c = guild(ctx)?.channels.cache.get(ctx.channelId); const id = ctx.args[0];
  if (!c || !id) return { title: 'Identifiant manquant', description: 'Colle l identifiant du message.' };
  const m = await c.messages.fetch(id).catch(() => null);
  if (!m) return { title: 'Message introuvable', description: '-' };
  await m.pin().catch(() => {});
  return { title: 'Message epingle', description: '#' + c.name };
}, { permission: perm.ManageMessages });

/* ---------------- automod et antiraid ---------------- */
add('automod-etat', AUTO, 'Affiche les règles automod du serveur.', async (ctx) => {
  const g = guild(ctx); if (!g) return boundedNotice('Serveur uniquement', 'Affiche les regles automod depuis un serveur.');
  const [rowAttempt, cfgAttempt] = await Promise.all([
    attemptDiscordAction(() => prisma.moduleSettings.findUnique({ where: { guildId_moduleId: { guildId: g.id, moduleId: ctx.botId + ':automod' } } })),
    attemptDiscordAction(() => prisma.guildConfig.findUnique({ where: { botId_guildId: { botId: ctx.botId, guildId: g.id } } })),
  ]);
  if (!rowAttempt.ok || !cfgAttempt.ok) return storageFailureEmbed('État de l’automod indisponible', 'La configuration de la modération automatique n a pas pu être lue.');
  const r = (rowAttempt.value?.settings ?? {}) as any;
  const actif = Boolean(cfgAttempt.value?.automod);
  const mentions = typeof r.mentions === 'number' && Number.isFinite(r.mentions) ? Math.min(50, Math.max(0, Math.trunc(r.mentions))) : 6;
  const mots = Array.isArray(r.words) ? r.words.length : 0;
  const exemptes = Array.isArray(r.exemptRoles) ? r.exemptRoles.length : 0;
  return {
    ...successEmbed('État de l’automod', actif ? 'La modération automatique est active sur ce serveur.' : 'La modération automatique est désactivée sur ce serveur.', [
      { name: 'État', value: actif ? '🟢 Activé' : '🔴 Désactivé', inline: true },
      { name: 'Invitations', value: r.invites === false ? '🟢 Autorisées' : '🔴 Bloquées', inline: true },
      { name: 'Liens externes', value: r.links ? '🔴 Bloqués' : '🟢 Autorisés', inline: true },
      { name: 'Seuil mentions', value: String(mentions), inline: true },
      { name: 'Mots bloqués', value: String(mots), inline: true },
      { name: 'Rôles exemptés', value: String(exemptes), inline: true },
    ]),
    footer: clipActionText('Active ou coupe avec ' + ctx.prefix + 'automod oui/non.', 120),
    v2Text: buildAutomodStateV2Text({ active: actif, invitesAllowed: r.invites !== false, linksBlocked: Boolean(r.links), mentions, words: mots, exemptRoles: exemptes }),
  };
});
add('automod-liens', AUTO, 'Autorise ou bloque les liens.', async (ctx) => {
  const g = guild(ctx); const on = (ctx.args[0] || '').toLowerCase() !== 'off';
  const key = { guildId_moduleId: { guildId: g.id, moduleId: ctx.botId + ':automod' } };
  const row = await prisma.moduleSettings.findUnique({ where: key }).catch(() => null);
  const s = { invites: true, mentions: 6, words: [], exemptRoles: [], ...((row?.settings ?? {}) as any), links: on };
  await prisma.moduleSettings.upsert({ where: key, update: { settings: s }, create: { guildId: g.id, moduleId: ctx.botId + ':automod', enabled: true, settings: s } }).catch(() => {});
  return { title: 'Automod', description: 'Liens ' + (on ? 'bloques' : 'autorises') + '.' };
}, { permission: perm.ManageGuild });
add('automod-invitations', AUTO, 'Autorise ou bloque les invitations Discord.', async (ctx) => {
  const g = guild(ctx); const on = (ctx.args[0] || '').toLowerCase() !== 'off';
  const key = { guildId_moduleId: { guildId: g.id, moduleId: ctx.botId + ':automod' } };
  const row = await prisma.moduleSettings.findUnique({ where: key }).catch(() => null);
  const s = { mentions: 6, words: [], exemptRoles: [], ...((row?.settings ?? {}) as any), invites: on };
  await prisma.moduleSettings.upsert({ where: key, update: { settings: s }, create: { guildId: g.id, moduleId: ctx.botId + ':automod', enabled: true, settings: s } }).catch(() => {});
  return { title: 'Automod', description: 'Invitations ' + (on ? 'bloquees' : 'autorisees') + '.' };
}, { permission: perm.ManageGuild });
add('automod-mentions', AUTO, 'Fixe le seuil de mentions par message.', async (ctx) => {
  const g = guild(ctx); const n = Math.min(25, Math.max(0, num(ctx) || 6));
  const key = { guildId_moduleId: { guildId: g.id, moduleId: ctx.botId + ':automod' } };
  const row = await prisma.moduleSettings.findUnique({ where: key }).catch(() => null);
  const s = { invites: true, words: [], exemptRoles: [], ...((row?.settings ?? {}) as any), mentions: n };
  await prisma.moduleSettings.upsert({ where: key, update: { settings: s }, create: { guildId: g.id, moduleId: ctx.botId + ':automod', enabled: true, settings: s } }).catch(() => {});
  return { title: 'Automod', description: 'Seuil de mentions : ' + n + '.' };
}, { permission: perm.ManageGuild });
add('mot-interdit', AUTO, 'Ajoute un mot interdit.', async (ctx) => {
  const g = guild(ctx); const w = ctx.args.join(' ').trim().toLowerCase();
  if (!w) return { title: 'Mot manquant', description: 'Exemple : !mot-interdit insultes' };
  const key = { guildId_moduleId: { guildId: g.id, moduleId: ctx.botId + ':automod' } };
  const row = await prisma.moduleSettings.findUnique({ where: key }).catch(() => null);
  const base: any = { invites: true, links: false, mentions: 6, words: [], exemptRoles: [], ...((row?.settings ?? {}) as any) };
  base.words = Array.from(new Set([...(base.words ?? []), w])).slice(0, 200);
  await prisma.moduleSettings.upsert({ where: key, update: { settings: base }, create: { guildId: g.id, moduleId: ctx.botId + ':automod', enabled: true, settings: base } }).catch(() => {});
  return { title: 'Mot interdit ajoute', description: w + ' (' + base.words.length + ' au total)' };
}, { permission: perm.ManageGuild });
add('mots-interdits', AUTO, 'Liste les mots interdits.', async (ctx) => {
  const g = guild(ctx);
  if (!g) return boundedNotice('Serveur uniquement', 'Affiche les mots interdits depuis un serveur.');
  const loaded = await attemptDiscordAction(() => prisma.moduleSettings.findUnique({ where: { guildId_moduleId: { guildId: g.id, moduleId: ctx.botId + ':automod' } } }));
  if (!loaded.ok) return storageFailureEmbed('Mots interdits indisponibles', 'La liste des mots interdits n a pas pu être lue. Réessaie dans un instant.');
  return buildForbiddenWordsEmbed(loaded.value?.settings);
});
add('antiraid-etat', AUTO, 'Affiche la protection antiraid.', async (ctx) => {
  const g = guild(ctx); if (!g) return boundedNotice('Serveur uniquement', 'Affiche la protection antiraid depuis un serveur.');
  const rowAttempt = await attemptDiscordAction(() => prisma.moduleSettings.findUnique({ where: { guildId_moduleId: { guildId: g.id, moduleId: ctx.botId + ':antiraid' } } }));
  if (!rowAttempt.ok) return storageFailureEmbed('État de l’antiraid indisponible', 'La configuration antiraid n a pas pu être lue.');
  const s = (rowAttempt.value?.settings ?? {}) as any;
  const active = s.enabled === true;
  const seuil = typeof s.joinsPerMinute === 'number' && Number.isFinite(s.joinsPerMinute) ? Math.min(50, Math.max(3, Math.trunc(s.joinsPerMinute))) : 8;
  return {
    ...successEmbed('Antiraid', active ? 'La protection antiraid est active sur ce serveur.' : 'La protection antiraid est inactive sur ce serveur.', [
      { name: 'Protection', value: active ? '🟢 Active' : '🔴 Inactive', inline: true },
      { name: 'Seuil', value: seuil + ' arrivées/min', inline: true },
      { name: 'Réglage', value: 'Active avec ' + ctx.prefix + 'antiraid-activer.', inline: false },
    ]),
    footer: clipActionText('n0mit GestionBot -Ext · antiraid', 120),
    v2Text: buildAntiraidStateV2Text({ active, joinsPerMinute: seuil }),
  };
});
add('antiraid-activer', AUTO, 'Active ou coupe l antiraid.', async (ctx) => {
  const g = guild(ctx); const on = (ctx.args[0] || '').toLowerCase() !== 'off';
  const key = { guildId_moduleId: { guildId: g.id, moduleId: ctx.botId + ':antiraid' } };
  const row = await prisma.moduleSettings.findUnique({ where: key }).catch(() => null);
  const s = { joinsPerMinute: 8, ...((row?.settings ?? {}) as any), enabled: on };
  await prisma.moduleSettings.upsert({ where: key, update: { settings: s }, create: { guildId: g.id, moduleId: ctx.botId + ':antiraid', enabled: true, settings: s } }).catch(() => {});
  return { title: 'Antiraid', description: on ? 'Protection activee.' : 'Protection coupee.' };
}, { permission: perm.ManageGuild });
add('antiraid-seuil', AUTO, 'Fixe le seuil d arrivees par minute.', async (ctx) => {
  const g = guild(ctx); const n = Math.min(50, Math.max(3, num(ctx) || 8));
  const key = { guildId_moduleId: { guildId: g.id, moduleId: ctx.botId + ':antiraid' } };
  const row = await prisma.moduleSettings.findUnique({ where: key }).catch(() => null);
  const s = { ...((row?.settings ?? {}) as any), joinsPerMinute: n };
  await prisma.moduleSettings.upsert({ where: key, update: { settings: s }, create: { guildId: g.id, moduleId: ctx.botId + ':antiraid', enabled: true, settings: s } }).catch(() => {});
  return { title: 'Antiraid', description: 'Seuil : ' + n + ' arrivees par minute.' };
}, { permission: perm.ManageGuild });

/* ---------------- tickets, roles, vocal, accueil ---------------- */
add('ticket-ajouter', TI, 'Ajoute un membre au ticket courant.', async (ctx) => {
  const m = await targetMember(ctx); const c = guild(ctx)?.channels.cache.get(ctx.channelId);
  if (!m) return failureEmbed('Ajout impossible', { code: 10007 }, { action: 'Ajouter au ticket' });
  if (!c) return failureEmbed('Ajout impossible', { code: 10003 }, { action: 'Ajouter au ticket' });
  const res = await attemptDiscordAction(() => c.permissionOverwrites.edit(m.id, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true }));
  if (!res.ok) return failureEmbed('Ajout impossible', res.error, { action: 'Ajouter au ticket', target: m.user?.tag });
  return successEmbed('Membre ajoute au ticket', m.user.tag + ' voit maintenant ce ticket.', [{ name: 'Salon', value: '<#' + c.id + '>', inline: true }]);
}, { permission: perm.ManageChannels });
add('ticket-retirer', TI, 'Retire un membre du ticket courant.', async (ctx) => {
  const m = await targetMember(ctx); const c = guild(ctx)?.channels.cache.get(ctx.channelId);
  if (!m) return failureEmbed('Retrait impossible', { code: 10007 }, { action: 'Retirer du ticket' });
  if (!c) return failureEmbed('Retrait impossible', { code: 10003 }, { action: 'Retirer du ticket' });
  const res = await attemptDiscordAction(() => c.permissionOverwrites.delete(m.id));
  if (!res.ok) return failureEmbed('Retrait impossible', res.error, { action: 'Retirer du ticket', target: m.user?.tag });
  return successEmbed('Membre retire du ticket', m.user.tag + ' n a plus acces.', [{ name: 'Salon', value: '<#' + c.id + '>', inline: true }]);
}, { permission: perm.ManageChannels });
add('ticket-renommer', TI, 'Renomme le ticket courant.', async (ctx) => {
  const c = guild(ctx)?.channels.cache.get(ctx.channelId);
  const n = ctx.args.join('-').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/-+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
  if (!c) return failureEmbed('Renommage impossible', { code: 10003 }, { action: 'Renommer le ticket' });
  if (!n) return failureEmbed('Renommage impossible', { code: 50035 }, { action: 'Renommer le ticket' });
  const nextName = ('ticket-' + n).slice(0, 100);
  const res = await attemptDiscordAction(() => c.setName(nextName));
  if (!res.ok) return failureEmbed('Renommage impossible', res.error, { action: 'Renommer le ticket', target: nextName });
  return successEmbed('Ticket renomme', '<#' + c.id + '> s appelle maintenant **' + nextName + '**.', [{ name: 'Nom', value: nextName, inline: true }]);
}, { permission: perm.ManageChannels });
add('tickets-ouverts', TI, 'Liste les tickets ouverts.', async (ctx) => {
  const g = guild(ctx);
  if (!g) return boundedNotice('Serveur uniquement', 'Liste les tickets depuis un serveur.');
  const where = { botId: ctx.botId, guildId: g.id, status: 'open' as const };
  const loaded = await attemptDiscordAction(async () => {
    const [rows, total] = await Promise.all([
      prisma.ticket.findMany({ where, orderBy: { createdAt: 'desc' }, take: OPEN_TICKETS_LIMIT }),
      prisma.ticket.count({ where }),
    ]);
    return { rows, total };
  });
  if (!loaded.ok) return storageFailureEmbed('Tickets ouverts indisponibles', 'La liste des tickets n a pas pu être lue. Réessaie dans un instant.');
  const openSpec = buildOpenTicketsEmbed(loaded.value.rows, loaded.value.total, ctx.prefix);
  return { ...openSpec, v2Text: buildOpenTicketsV2Text(loaded.value.rows, loaded.value.total, ctx.prefix) };
});
add('ticket-fermer2', TI, 'Ferme le ticket courant ou un ticket par identifiant, puis l archive.', async (ctx) => {
  const g = guild(ctx);
  if (!g) return { title: 'Serveur uniquement', description: '-' };
  const wanted = text(ctx).trim();
  let channelId = String(ctx.channelId);
  let ticketId: string | null = null;
  if (wanted) {
    const rows = await prisma.ticket.findMany({ where: { botId: ctx.botId, guildId: g.id, status: 'open' }, orderBy: { createdAt: 'desc' }, take: 200 }).catch(() => []);
    const clean = wanted.replace(/^#/, '').toLowerCase();
    const channelWanted = wanted.replace(/[<#>]/g, '').toLowerCase();
    const hits = rows.filter((r: any) => {
      const id = String(r.id ?? '').toLowerCase();
      return id === clean || id.endsWith(clean) || String(r.channelId ?? '').toLowerCase() === channelWanted;
    });
    if (hits.length !== 1) return { title: 'Ticket introuvable', description: hits.length ? 'Identifiant ambigu, choisis une suggestion.' : 'Aucun ticket ouvert ne correspond.' };
    ticketId = String((hits[0] as any).id);
    channelId = String((hits[0] as any).channelId);
  }
  const c = g.channels.cache.get(channelId) ?? await g.channels.fetch(channelId).catch(() => null);
  if (ticketId) await prisma.ticket.update({ where: { id: ticketId }, data: { status: 'closed', closedAt: new Date() } }).catch(() => {});
  else await prisma.ticket.updateMany({ where: { botId: ctx.botId, guildId: g.id, channelId }, data: { status: 'closed', closedAt: new Date() } }).catch(() => {});
  if (!c) return { title: 'Ticket ferme', description: 'Le salon etait deja introuvable; statut mis a jour.' };
  await c.delete().catch(() => {});
  return { title: 'Ticket ferme', description: 'Le salon a ete supprime.' };
}, { permission: perm.ManageChannels, options: [{ name: 'identifiant', description: 'Ticket à fermer (vide = ticket courant)', type: 'string', required: false, autocomplete: true }] });
add('role-temporaire', AD, 'Attribue un rôle pour une durée limitée.', async (ctx) => {
  const m = await targetMember(ctx); const min = Math.min(10080, Math.max(1, num(ctx, 1) || 60));
  const rn = ctx.args.slice(2).join(' '); const g = guild(ctx);
  if (!m || !g) return { title: 'Membre introuvable', description: 'Mentionne un membre, puis la duree, puis le role.' };
  const r = [...g.roles.cache.values()].find((x: any) => x.name.toLowerCase() === rn.toLowerCase());
  if (!r) return { title: 'Role introuvable', description: 'Nom exact du role attendu.' };
  await m.roles.add(r).catch(() => {});
  return { title: 'Role temporaire', description: r.name + ' pour ' + m.user.tag + ' pendant ' + min + ' minutes (retrait automatique a programmer).' };
}, { permission: perm.ManageRoles });
add('salon-temporaire', AD, 'Crée un salon vocal temporaire.', async (ctx) => {
  const g = guild(ctx); const name = ctx.args.join(' ') || 'Salon temporaire';
  const c = await g?.channels.create({ name, type: 2 }).catch(() => null);
  return c ? { title: 'Salon vocal cree', description: c.name } : { title: 'Creation impossible', description: 'Verifie mes droits.' };
}, { permission: perm.ManageChannels });
add('stats-messages', AC, 'Classement des membres les plus actifs.', async (ctx) => {
  const g = guild(ctx); if (!g) return { title: 'Serveur uniquement', description: '-' };
  const rows = await prisma.level.findMany({ where: { botId: ctx.botId, guildId: g.id }, orderBy: { messages: 'desc' }, take: 10 }).catch(() => []);
  return { title: 'Membres les plus actifs', description: rows.map((r, i) => (i + 1) + '. <@' + r.userId + '> - ' + r.messages + ' messages').join('\n') || 'Pas encore de données.' };
});
add('niveau', AC, 'Affiche ton niveau.', async (ctx) => {
  const g = guild(ctx); if (!g || !ctx.member) return { title: 'Serveur uniquement', description: '-' };
  const row = await prisma.level.findUnique({ where: { botId_guildId_userId: { botId: ctx.botId, guildId: g.id, userId: (ctx.member as any).id } } }).catch(() => null);
  if (!row) return { title: 'Niveau', description: 'Aucun message compte pour le moment.' };
  return { title: 'Niveau', description: 'XP ' + row.xp + ' - ' + row.messages + ' messages.' };
});
add('classement', AC, 'Classement XP du serveur.', async (ctx) => {
  const g = guild(ctx); if (!g) return { title: 'Serveur uniquement', description: '-' };
  const rows = await prisma.level.findMany({ where: { botId: ctx.botId, guildId: g.id }, orderBy: { xp: 'desc' }, take: 10 }).catch(() => []);
  return { title: 'Classement', description: rows.map((r, i) => (i + 1) + '. <@' + r.userId + '> - ' + r.xp + ' XP').join('\n') || 'Pas encore de données.' };
});
add('bienvenue-test', 'Accueil', 'Teste le message de bienvenue sur toi.', async (ctx) => {
  const g = guild(ctx); const m = member(ctx);
  if (!g || !m) return boundedNotice('Serveur uniquement', 'Cette commande se lance dans un serveur.');
  const loaded = await attemptDiscordAction(() => prisma.guildConfig.findUnique({ where: { botId_guildId: { botId: ctx.botId, guildId: g.id } } }));
  if (!loaded.ok) return storageFailureEmbed('Accueil indisponible', 'La configuration d accueil n a pas pu etre lue. Reessaie dans un instant.');
  const cfg = loaded.value;
  const channelId = cfg?.welcomeChannelId ? String(cfg.welcomeChannelId) : '';
  const ch = channelId ? g.channels.cache.get(channelId) : null;
  if (!ch || typeof ch.send !== 'function') return boundedNotice('Salon d accueil non configure', 'Choisis un salon d accueil dans le panneau ou avec !config.');
  const memberLabel = m.id ? '<@' + m.id + '>' : String(m.user?.username ?? 'membre test');
  const content = renderWelcomeMessage(cfg?.welcomeText, memberLabel, String(g.name ?? 'ce serveur'), Number(g.memberCount));
  const sent = await attemptDiscordAction(() => (ch as any).send({ content }));
  if (!sent.ok) return failureEmbed('Message de test impossible', sent.error, { action: 'Envoyer le message d accueil', target: '#' + String((ch as any).name ?? 'salon') });
  const welcomeTest = buildWelcomeTestEmbed(channelId, content);
  return { ...welcomeTest, v2Text: buildWelcomeTestV2Text(channelId, content) };
}, { permission: perm.ManageGuild });
add('maintenance', 'Owner', 'Bascule le bot en maintenance (owner).', async () => ({ title: 'Maintenance', description: 'Mode maintenance a piloter depuis le panneau, pas depuis Discord.' }), { owner: true });
add('licence-info', 'Owner', 'Affiche la licence et le plan du bot.', async (ctx) => buildLicenceInfoEmbed(ctx.licence, ctx.plan));

export const EXTRA_PACKS: Command[] = OUT;

/* ---------------- deuxième vague : conversions et outils ---------------- */
const CONV2: Array<[string, string, number, string]> = [
  ['toises-metres', 'toises en mètrès', 1.949, ' m'], ['lieues-km', 'lieues en km', 4.828, ' km'],
  ['pieds-pouces', 'pieds en pouces', 12, ' in'], ['pouces-pieds', 'pouces en pieds', 1 / 12, ' ft'],
  ['yards-metres', 'yards en mètrès', 0.9144, ' m'], ['metres-yards', 'mètrès en yards', 1.09361, ' yd'],
  ['milles-marins-km', 'milles marins en km', 1.852, ' km'], ['km-milles-marins', 'km en milles marins', 0.539957, ' nmi'],
  ['stones-kg', 'stones en kg', 6.35029, ' kg'], ['kg-stones', 'kg en stones', 0.157473, ' st'],
  ['tonnes-kg', 'tonnes en kg', 1000, ' kg'], ['quintaux-kg', 'quintaux en kg', 100, ' kg'],
  ['cl-ml', 'centilitres en ml', 10, ' ml'], ['dl-ml', 'decilitres en ml', 100, ' ml'],
  ['m3-litres', 'm3 en litres', 1000, ' L'], ['pintes-litres', 'pintes US en litres', 0.473176, ' L'],
  ['tasses-ml', 'tasses US en ml', 236.588, ' ml'], ['cuilleres-ml', 'cuilleres a soupe en ml', 14.7868, ' ml'],
  ['secondes-minutes', 'secondes en minutes', 1 / 60, ' min'], ['secondes-heures', 'secondes en heures', 1 / 3600, ' h'],
  ['millisecondes-secondes', 'ms en secondes', 1 / 1000, ' s'], ['jours-semaines', 'jours en semaines', 1 / 7, ' sem'],
  ['jours-mois', 'jours en mois', 1 / 30.4375, ' mois'], ['jours-ans', 'jours en années', 1 / 365.25, ' ans'],
  ['bits-octets', 'bits en octets', 1 / 8, ' o'], ['ko-o', 'Ko en octets', 1024, ' o'],
  ['go-to', 'Go en To', 1 / 1024, ' To'], ['to-go', 'To en Go', 1024, ' Go'],
  ['radians-degres', 'radians en degrés', 57.2958, ' deg'], ['degres-radians', 'degrés en radians', 0.0174533, ' rad'],
  ['bars-psi', 'bars en psi', 14.5038, ' psi'], ['psi-bars', 'psi en bars', 0.0689476, ' bar'],
  ['chevaux-kw', 'chevaux en kW', 0.735499, ' kW'], ['kw-chevaux', 'kW en chevaux', 1.35962, ' ch'],
  ['calories-joules', 'calories en joules', 4.184, ' J'], ['kwh-mj', 'kWh en MJ', 3.6, ' MJ'],
  ['noeuds-mph', 'noeuds en mph', 1.15078, ' mph'], ['hectares-m2', 'hectares en m2', 10000, ' m2'],
];
for (const [name, titre, factor, unit] of CONV2) {
  add(name, U, 'Convertisseur : ' + titre + '.', async (ctx) => {
    const n = num(ctx);
    if (!Number.isFinite(n)) return { title: 'Valeur manquante', description: 'Exemple : !' + name + ' 10' };
    return { title: titre, description: n + ' donne ' + Math.round(n * factor * 1000) / 1000 + unit };
  }, { options: [{ name: 'valeur', description: 'Valeur a convertir', type: 'string', required: true }] });
}

/* ---------------- references et aides ---------------- */
const DOCS: Array<[string, string, string, string]> = [
  ['reglement', 'Accueil', 'Affiche le reglement du serveur.', 'Respect entre membres, pas de spam, pas de publicite non autorisee, les decisions du staff se discutent en ticket.'],
  ['commandes-utiles', 'Outils', 'Rappelle les commandes de base.', 'aide, serveurinfo, mesdroits, config, ticket, rolemenu, modpanel, dossier.'],
  ['comment-ticket', 'Tickets', 'Explique comment ouvrir un ticket.', 'Utilise le bouton du panneau de tickets ou !ticket, decris ton probleme, le staff te repond dans le salon prive.'],
  ['comment-signaler', 'Moderation', 'Explique comment signaler un membre.', 'Ouvre un ticket avec la preuve (capture ou identifiant du message), le staff traite le dossier.'],
  ['bonnes-pratiques', 'Accueil', 'Bonnes pratiques de modération.', 'Toujours une raison, une trace au dossier, et un second avis pour un bannissement definitif.'],
  ['changelog', 'Outils', 'Dernieres evolutions du bot.', 'Panneau v2, diagnostic des salons, test du journal, nouveau catalogue de commandes.'],
  ['statut', 'Outils', 'Etat du service.', 'Le service est surveille en continu ; en cas de coupure, le bot revient seul ou un redeploiement est lance.'],
  ['support', 'Tickets', 'Comment contacter le support.', 'Ouvre un ticket dans le serveur, le staff repond sous 24 h ouvrées.'],
  ['premium', 'Owner', 'Ce que contient l offre premium.', 'Modules avances, sauvegardes, connecteurs, priorite de support.'],
  ['invitation-bot', 'Owner', 'Comment inviter le bot.', 'Utilise le lien d invitation de la fiche bot du panneau, avec les permissions recommandees.'],
  ['permissions-recommandees', 'Owner', 'Permissions a donner au bot.', 'Gerer les roles, les salons, les messages, expulser et bannir, mode lent, gerer le serveur.'],
  ['securite-compte', 'Outils', 'Proteger son compte Discord.', 'Active la double authentification, ne partage jamais ton token, mefie-toi des liens de cadeau.'],
  ['regles-automod', 'Automod', 'Comment fonctionne l automod.', 'Invitations et liens bloques selon la configuration, seuil de mentions, mots interdits, roles exemptes.'],
  ['regles-antiraid', 'Automod', 'Comment fonctionne l antiraid.', 'Au-dela du seuil d arrivees par minute, les nouveaux comptes sont signales dans le salon de journal.'],
  ['guide-roles', 'Administration', 'Conseils pour organiser les rôles.', 'Un role par niveau hierarchique, des couleurs lisibles, jamais de role d administration cumule sans raison.'],
  ['guide-salons', 'Administration', 'Conseils pour organiser les salons.', 'Une categorie par usage, des noms courts, les salons de journal en acces restreint.'],
  ['guide-logs', 'Administration', 'Quoi journaliser.', 'Arrivees et departs, messages supprimes et edites, creations de salons et roles, sanctions.'],
  ['guide-bienvenue', 'Accueil', 'Configurer le message de bienvenue.', 'Choisis le salon d accueil dans le panneau, personnalise le texte, teste avec !bienvenue-test.'],
  ['guide-tickets', 'Tickets', 'Configurer les tickets.', 'Publie le panneau de tickets dans un salon dedie, restreins la categorie au staff.'],
];
for (const [name, cat, desc] of DOCS) add(name, cat, desc, async (ctx) => reel(name, ctx));

/* ---------------- jeux et fun supplementaires ---------------- */
const FUN2: Array<[string, string, () => string]> = [
  ['blague2', 'Deuxieme blague.', () => ['Le papier dit a la feuille : arrete de me suivre.', 'Un ordinateur entre dans un bar : je prends un cafe binaire.'][rnd(2)] ?? ''],
  ['citation2', 'Autre citation.', () => ['La discipline pese grammes, le regret pese tonnes.', 'Fais simple, fais juste, fais-le maintenant.'][rnd(2)] ?? ''],
  ['defi', 'Un défi pour le serveur.', () => 'Defi du jour : ecris un message sans faute dans le salon general.'],
  ['punition', 'Une punition ludique.', () => 'Punition : changer de pseudo pendant une heure.'],
  ['couleur', 'Couleur aléatoire.', () => '#' + Math.floor(Math.random() * 16777215).toString(16).padStart(6, '0')],
  ['emoji', 'Emoji aléatoire.', () => ['🔥', '🎉', '🚀', '🌊', '🍀', '⚡'][rnd(6)]!],
  ['animal', 'Animal totem.', () => ['loup', 'renard', 'aigle', 'dauphin', 'panda', 'tigre'][rnd(6)]!],
  ['prenom', 'Prenom aléatoire.', () => ['Alex', 'Sam', 'Noa', 'Charlie', 'Lou', 'Camille'][rnd(6)]!],
  ['pays', 'Pays au hasard.', () => ['Japon', 'Bresil', 'Norvege', 'Maroc', 'Canada', 'Italie'][rnd(6)]!],
  ['film', 'Film au hasard.', () => ['Inception', 'Le Prestige', 'Interstellar', 'Whiplash', 'Parasite'][rnd(5)]!],
  ['livre', 'Livre au hasard.', () => ['Dune', 'Sapiens', 'Le Petit Prince', '1984'][rnd(4)]!],
  ['musique', 'Style musical au hasard.', () => ['jazz', 'rock', 'electro', 'classique', 'rap'][rnd(5)]!],
  ['nom-de-code', 'Nom de code aléatoire.', () => ['Faucon 12', 'Echo 7', 'Onyx 3', 'Vega 9'][rnd(4)]!],
  ['equipe-nom', 'Nom d équipe aléatoire.', () => ['Les Faucons', 'Les Titans', 'Les Renards', 'Les Cometes'][rnd(4)]!],
  ['de-alias', 'Alias de de.', () => 'De lance : ' + (1 + rnd(6))],
  ['double-de', 'Deux des.', () => { const a = 1 + rnd(6), b = 1 + rnd(6); return a + ' et ' + b; }],
  ['triple-de', 'Trois des.', () => { const a = 1 + rnd(6), b = 1 + rnd(6), c = 1 + rnd(6); return a + ', ' + b + ', ' + c; }],
  ['carte-noire', 'Carte de jeu noire.', () => 'Roi de pique'],
  ['carte-rouge', 'Carte de jeu rouge.', () => 'Dame de coeur'],
  ['lancer', 'Lance un objet virtuel.', () => 'Tu lances un de et obtiens ' + (1 + rnd(6)) + '.'],
  ['pari', 'Pari virtuel sans argent reel.', () => 'Pari simule : ' + (rnd(2) ? 'gagne' : 'perdu') + '.'],
  ['note', 'Note aléatoire sur 20.', () => (Math.round(Math.random() * 200) / 10) + '/20'],
  ['avis', 'Avis aléatoire.', () => ['Excellent', 'Tres bien', 'Bien', 'Moyen', 'A revoir'][rnd(5)]!],
  ['humeur', 'Humeur du bot.', () => ['de bonne humeur', 'concentre', 'fatigue', 'pret a aider'][rnd(4)]!],
  ['boost-idee', 'Idee de boost serveur.', () => 'Organise une soiree jeux dans un salon vocal.'],
  ['conseil', 'Conseil du jour.', () => 'Reponds aux nouveaux membres dans les 24 h, la retention grimpe.'],
  ['objectif', 'Objectif de communaute.', () => 'Atteindre 10 messages par membre actif cette semaine.'],
  ['sondage-idee', 'Idee de sondage.', () => 'Quel salon creer ensuite : jeux, musique ou entraide ?'],
  ['annonce-idee', 'Idee d annonce.', () => 'Annonce les nouveautes du serveur chaque vendredi.'],
  ['evenement', 'Idee d evenement.', () => 'Tournoi interne ce week-end, inscriptions en ticket.'],
];
for (const [name, desc, f] of FUN2) add(name, J, desc, async () => ({ title: name, description: f() }));

/* ---------------- outils supplementaires ---------------- */
add('uuid', U, 'Genere un identifiant unique.', async () => ({ title: 'Identifiant', description: crypto.randomUUID() }));
add('hash', U, 'Calcule une empreinte SHA-256.', async (ctx) => {
  const v = text(ctx); if (!v) return { title: 'Texte manquant', description: 'Exemple : !hash bonjour' };
  const { createHash } = await import('node:crypto');
  return { title: 'SHA-256', description: createHash('sha256').update(v).digest('hex') };
});
add('aleatoire', U, 'Nombre aléatoire entre deux bornes.', async (ctx) => {
  const a = num(ctx, 0) || 1, b = num(ctx, 1) || 100;
  return { title: 'Nombre', description: String(Math.min(a, b) + rnd(Math.abs(b - a) + 1)) };
});
add('min', U, 'Plus petite valeur d une liste.', async (ctx) => {
  const a = ctx.args.map(Number).filter(Number.isFinite);
  return a.length ? { title: 'Minimum', description: String(Math.min(...a)) } : { title: 'Nombres manquants', description: 'Exemple : !min 5 2 9' };
});
add('max', U, 'Plus grande valeur d une liste.', async (ctx) => {
  const a = ctx.args.map(Number).filter(Number.isFinite);
  return a.length ? { title: 'Maximum', description: String(Math.max(...a)) } : { title: 'Nombres manquants', description: 'Exemple : !max 5 2 9' };
});
add('parite', U, 'Dit si un nombre est pair ou impair.', async (ctx) => {
  const n = num(ctx); if (!Number.isFinite(n)) return { title: 'Nombre manquant', description: 'Exemple : !parite 42' };
  return { title: 'Parite', description: n % 2 === 0 ? 'Pair.' : 'Impair.' };
});
add('premier', U, 'Dit si un nombre est premier.', async (ctx) => {
  const n = Math.floor(num(ctx)); if (!Number.isFinite(n) || n < 2) return { title: 'Nombre manquant', description: 'Exemple : !premier 97' };
  let p = true; for (let i = 2; i <= Math.sqrt(n); i++) if (n % i === 0) { p = false; break; }
  return { title: 'Nombre premier', description: p ? 'Oui, ' + n + ' est premier.' : 'Non, ' + n + ' n est pas premier.' };
});
add('factorielle', U, 'Calcule une factorielle.', async (ctx) => {
  const n = Math.floor(num(ctx)); if (!Number.isFinite(n) || n < 0 || n > 20) return { title: 'Nombre invalide', description: 'Entre 0 et 20.' };
  let r = 1; for (let i = 2; i <= n; i++) r *= i;
  return { title: 'Factorielle', description: n + '! = ' + r };
});
add('bases', U, 'Convertit un nombre dans plusieurs bases.', async (ctx) => {
  const n = Math.floor(num(ctx)); if (!Number.isFinite(n)) return { title: 'Nombre manquant', description: 'Exemple : !bases 255' };
  return { title: 'Bases', description: 'decimal ' + n + ' - binaire ' + n.toString(2) + ' - octal ' + n.toString(8) + ' - hexa ' + n.toString(16) };
});

add('setup', 'Owner', 'Etat de la configuration du serveur et prochaines etapes.', async (ctx) => {
  const g = guild(ctx);
  if (!g) return boundedNotice('Serveur uniquement', 'Cette commande se lance dans un serveur.');
  const loaded = await attemptDiscordAction(() => prisma.guildConfig.findUnique({ where: { botId_guildId: { botId: ctx.botId, guildId: g.id } } }));
  if (!loaded.ok) return storageFailureEmbed('Configuration indisponible', 'La configuration du serveur n a pas pu etre lue. Reessaie dans un instant.');
  const cfg = loaded.value;
  const locale = normalizeLocale((cfg as any)?.locale);
  const guide = buildSetupGuide([
    { id: 'onboarded', label: translate(locale, 'setup.step.onboarded'), done: Boolean(cfg?.onboarded), hint: translate(locale, 'setup.hint.onboarded') },
    { id: 'prefix', label: translate(locale, 'setup.step.prefix'), done: Boolean(cfg?.prefix), hint: translate(locale, 'setup.hint.prefix', { cmd: ctx.prefix + 'prefixe' }) },
    { id: 'welcome', label: translate(locale, 'setup.step.welcome'), done: Boolean(cfg?.welcomeChannelId), hint: translate(locale, 'setup.hint.welcome', { cmd: '/config' }) },
    { id: 'logs', label: translate(locale, 'setup.step.logs'), done: Boolean(cfg?.logChannelId), hint: translate(locale, 'setup.hint.logs', { cmd: '/logs configurer' }) },
  ], locale);
  return boundEmbedSpec({
    title: uxTitle(guide.tone, guide.title),
    tone: guide.tone,
    description: guide.checklist,
    fields: [
      ...guide.fields,
      { name: translate(locale, 'setup.field.commands'), value: translate(locale, 'setup.commands_value', { prefix: ctx.prefix }), inline: false },
      { name: translate(locale, 'setup.field.panel'), value: translate(locale, 'setup.panel_hint'), inline: false },
    ],
    footer: guide.footer,
  });
}, { owner: true });
/* ---------------- troisieme vague : actions rapides ---------------- */
const QUICK: Array<[string, string, string, string]> = [
  ['garde', 'Moderation', 'Mentionne les règles à respecter.', 'Rappel : respect, pas de spam, pas de pub, signalement en ticket.'],
  ['rappel-regles', 'Accueil', 'Rappelle les règles principales.', 'Respect, pas de spam, pas de contenu illegal, les litiges se reglent en ticket.'],
  ['info-sanction', 'Moderation', 'Explique les sanctions possibles.', 'Avertissement, exclusion temporaire, expulsion, bannissement, selon la gravite et la recidive.'],
  ['recidive', 'Moderation', 'Explique la recidive.', 'Deux sanctions en moins de 30 jours declenchent une exclusion plus longue.'],
  ['procedure-ban', 'Moderation', 'Procedure de bannissement.', 'Preuve, raison ecrite, second avis du staff, bannissement, trace au dossier.'],
  ['procedure-unban', 'Moderation', 'Procedure de debannissement.', 'Verifier le dossier, demander l accord du staff, debannir, journaliser.'],
  ['procedure-signalement', 'Moderation', 'Procedure de signalement.', 'Ticket avec capture et identifiant du message, le staff qualifie et sanctionne.'],
  ['qui-contacter', 'Tickets', 'Qui contacter selon le besoin.', 'Un membre du staff en ticket pour une sanction, un administrateur pour un probleme technique.'],
  ['ou-est-le-panneau', 'Administration', 'Ou trouver le panneau admin.', 'Le panneau est accessible depuis le lien fourni par le bot, onglet Vue d ensemble.'],
  ['comment-configurer', 'Administration', 'Comment configurer le serveur.', 'Panneau, fiche serveur : prefixe, salon d accueil, salon de journal, roles.'],
  ['verifier-journal', 'Administration', 'Comment tester le journal.', 'Bouton Tester le journal dans la fiche serveur, le message doit apparaitre dans le salon de journal.'],
  ['verifier-accueil', 'Administration', 'Comment tester l accueil.', 'Utilise !bienvenue-test, le message doit apparaitre dans le salon d accueil.'],
  ['roles-reaction', 'Administration', 'Comment fonctionnent les rôles à réaction.', 'Publication d un menu de roles, un clic ajoute ou retire le role, un role par menu.'],
  ['rolemenu-aide', 'Administration', 'Aide sur les menus de rôles.', 'Publie le menu dans le salon dedie, verifie que le bot peut gerer les roles.'],
  ['licence-verifier', 'Owner', 'Comment verifier une licence.', 'Onglet Licences du panneau puis Etat du bot, la cle et le plan sont affiches.'],
  ['plan-changer', 'Owner', 'Comment changer de plan.', 'Onglet Licences, bouton de changement de plan, confirmation par le propriétaire.'],
  ['sauvegarde', 'Owner', 'Comment sauvegarder la configuration.', 'Onglet Deploiement, export JSON de la configuration du serveur.'],
  ['restaurer', 'Owner', 'Comment restaurer une sauvegarde.', 'Import du fichier JSON depuis l onglet Deploiement, verification après import.'],
  ['connecteur', 'Owner', 'A quoi servent les connecteurs.', 'Relier le bot a un service externe pour les annonces et les statistiques.'],
  ['statistiques', 'Serveur', 'Quelles statistiques sont suivies.', 'Membres, messages, tickets, sanctions, activite sur 24 h.'],
  ['etat-modules', 'Administration', 'Quels modules sont actifs.', 'Onglet Modules du panneau, chaque module peut etre coupe independamment.'],
  ['couper-module', 'Administration', 'Comment couper un module.', 'Onglet Modules, interrupteur du module, les commandes associees sont retirees.'],
  ['relancer-bot', 'Owner', 'Comment relancer le bot.', 'Onglet Bots, bouton redemarrer, etat visible dans le journal.'],
  ['voir-journal', 'Administration', 'Ou voir le journal du serveur.', 'Onglet Journal du panneau, filtre par serveur et par type.'],
  ['diagnostic-serveur', 'Administration', 'Comment diagnostiquer un serveur.', 'Onglet Diagnostic, les salons et roles manquants sont listes avec leur identifiant.'],
  ['aide-tickets', 'Tickets', 'Aide sur les tickets.', 'Panneau de tickets, bouton d ouverture, categorie staff, fermeture avec archive.'],
  ['aide-automod', 'Automod', 'Aide sur l automod.', 'Active les filtres un par un, verifie dans le journal ce qui est bloque.'],
  ['aide-antiraid', 'Automod', 'Aide sur l antiraid.', 'Fixe un seuil realiste, surveille le journal lors des pics d arrivees.'],
  ['aide-logs', 'Administration', 'Aide sur les logs.', 'Un salon par type d evenement, acces restreint au staff.'],
  ['aide-roles-temp', 'Administration', 'Aide sur les rôles temporaires.', 'Role, duree en minutes, retrait automatique a l echeance.'],
  ['aide-vocal', 'Serveur', 'Aide sur les salons vocaux.', 'Salons temporaires crees a la demande, suppression quand le salon se vide.'],
  ['aide-economie', 'Jeux', 'Aide sur l economie virtuelle.', 'Monnaie virtuelle, boutique, transferts entre membres, sans argent reel.'],
  ['aide-giveaway', 'Jeux', 'Aide sur les tirages.', 'Creation d un tirage avec duree et gagnants, tirage aléatoire verifiable.'],
  ['aide-sondages', 'Jeux', 'Aide sur les sondages.', 'Question, options, duree, resultat affiche a la fin.'],
  ['aide-annonces', 'Administration', 'Aide sur les annonces.', 'Texte, salon cible, mention optionnelle, confirmation avant envoi.'],
  ['aide-modmail', 'Tickets', 'Aide sur le modmail.', 'Les messages prives des membres arrivent dans un fil dedie au staff.'],
  ['aide-formulaires', 'Tickets', 'Aide sur les formulaires.', 'Questions, champs obligatoires, reponses regroupees en ticket.'],
];
for (const [name, cat, desc] of QUICK) {
  const opts = name === 'couper-module'
    ? { options: [{ name: 'module', description: 'Nom du module à basculer', type: 'string' as const, required: true, autocomplete: true }] }
    : {};
  add(name, cat, desc, async (ctx) => reel(name, ctx), opts);
}


/* ---------------- commandes DOCS et QUICK : implementations reelles ---------------- */
async function msGet(gid: string, mod: string): Promise<any> {
  const r = await (prisma as any).moduleSettings.findUnique({ where: { guildId_moduleId: { guildId: gid, moduleId: mod } } }).catch(() => null);
  return r?.settings ?? null;
}
async function msSet(gid: string, mod: string, settings: any) {
  await (prisma as any).moduleSettings.upsert({ where: { guildId_moduleId: { guildId: gid, moduleId: mod } }, update: { settings }, create: { guildId: gid, moduleId: mod, settings } }).catch(() => {});
}
async function cfgOf(ctx: Ctx): Promise<any> {
  return prisma.guildConfig.findUnique({ where: { botId_guildId: { botId: ctx.botId, guildId: guild(ctx).id } } }).catch(() => null);
}
async function cnt(model: string, where: any): Promise<number> {
  try { return await (prisma as any)[model].count({ where }); } catch { return 0; }
}
function isStaff(ctx: Ctx, bit: bigint): boolean {
  const m: any = ctx.member;
  return Boolean(m?.permissions?.has?.(bit));
}
function modLines(o: any): string {
  if (!o || typeof o !== 'object') return 'Aucun reglage enregistre.';
  const keys = Object.keys(o);
  if (!keys.length) return 'Reglages par defaut.';
  return keys.map((k) => '- **' + k + '** : ' + (typeof o[k] === 'object' ? JSON.stringify(o[k]) : String(o[k]))).join('\n').slice(0, 1800);
}
async function reel(name: string, ctx: Ctx): Promise<EmbedSpec> {
  const g: any = guild(ctx);
  const gid = g.id;
  const b = ctx.botId;
  const p = ctx.prefix;
  switch (name) {
    case 'reglement': {
      const a = text(ctx);
      if (a) {
        if (!isStaff(ctx, PermissionFlagsBits.ManageGuild)) return { title: 'Règlement', description: 'Il faut la permission Gérer le serveur pour modifier le règlement.' };
        await msSet(gid, b + ':reglement', { text: a.slice(0, 1800) });
        return { title: 'Règlement enregistré', description: 'Le règlement est enregistré (' + a.length + ' caractères). Affiche-le avec ' + p + 'reglement.' };
      }
      const r = await msGet(gid, b + ':reglement');
      return r?.text ? { title: 'Règlement du serveur', description: String(r.text) } : { title: 'Règlement', description: 'Aucun règlement enregistré. Écris ' + p + 'reglement <texte> pour le définir.' };
    }
    case 'garde': case 'rappel-regles': {
      const r = await msGet(gid, b + ':reglement');
      const txt = r?.text ? String(r.text) : 'Respect, pas de spam, pas de publicité, les litiges se règlent en ticket.';
      return { title: 'Rappel du règlement', description: (g.defaultRole ? '<@&' + g.defaultRole.id + '> ' : '') + txt };
    }
    case 'commandes-utiles':
      return { title: 'Commandes utiles', description: 'Préfixe : **' + p + '**. Essentiels : ' + p + 'aide, ' + p + 'config, ' + p + 'ticket, ' + p + 'modpanel, ' + p + 'rolemenu, ' + p + 'reglement, ' + p + 'statistiques. Toutes les commandes sont dans ' + p + 'aide et /aide.' };
    case 'comment-ticket': case 'support': {
      const open = await cnt('ticket', { botId: b, guildId: gid, status: 'open' });
      return { title: 'Ouvrir un ticket', description: 'Tape ' + p + 'ticket pour créer ton salon privé avec le staff. Tickets ouverts actuellement : **' + open + '**.' };
    }
    case 'comment-signaler': {
      const cfg = await cfgOf(ctx);
      return { title: 'Signaler un membre', description: 'Ouvre un ticket avec la preuve (capture ou identifiant du message).' + (cfg?.logChannelId ? ' Les signalements sont journalisés dans <#' + cfg.logChannelId + '>.' : ' Aucun salon de journal n est configuré : ' + p + 'config.') };
    }
    case 'bonnes-pratiques': {
      const since = new Date(Date.now() - 7 * 86400000);
      const n = await cnt('sanction', { guildId: gid, createdAt: { gte: since } });
      return { title: 'Bonnes pratiques de modération', description: 'Sanctions enregistrées sur 7 jours : **' + n + '**. Toujours une raison écrite, une trace au dossier, et un second avis pour un bannissement définitif.' };
    }
    case 'changelog': {
      let ev = '';
      try { const rows = await (prisma as any).botEvent.findMany({ where: { botId: b }, take: 3 }); ev = rows.map((r: any) => '- ' + r.kind + ' : ' + String(r.message).slice(0, 80)).join('\n'); } catch { ev = ''; }
      return { title: 'Évolutions récentes', description: (ev ? 'Derniers événements du bot :\n' + ev : 'Aucun événement récent enregistré.') + '\nVersion en ligne : ' + ctx.botName + ' (' + ctx.plan + ').' };
    }
    case 'statut': {
      let db = 'ok';
      try { await prisma.$queryRaw`SELECT 1`; } catch { db = 'indisponible'; }
      return { title: 'État du service', description: 'Bot : **' + ctx.botName + '**, plan ' + ctx.plan + ', en ligne depuis ' + Math.floor(ctx.uptimeSec / 60) + ' min, latence ' + ctx.pingMs + ' ms, ' + ctx.guildCount + ' serveur(s). Base : ' + db + '.' };
    }
    case 'premium': case 'plan-changer': {
      const lic = ctx.licence ? ctx.licence.slice(0, 4) + '…' : 'aucune';
      return { title: 'Offre et licence', description: 'Plan actuel : **' + ctx.plan + '**. Licence : ' + lic + '.' + (name === 'plan-changer' ? ' Le changement de plan se fait avec le propriétaire du bot ; aucune modification n est possible depuis ce serveur.' : ' Le premium ajoute les modules avancés et la priorité de support.') };
    }
    case 'licence-verifier':
      return {
        title: 'Vérification de licence',
        description: 'Licence et plan affichés en lecture seule, sans la clé complète.',
        fields: [
          { name: 'Clé masquée', value: maskLicenceKey(ctx.licence), inline: false },
          { name: 'Plan', value: String(ctx.plan || 'gratuit'), inline: true },
          { name: 'Bot', value: ctx.botName, inline: true },
        ],
        footer: 'Vérification en lecture seule · clé masquée',
      };
    case 'invitation-bot': case 'ou-est-le-panneau': {
      const url = (process.env.PUBLIC_URL || 'https://nomite-bot-aeus.onrender.com') + '/bot/' + b;
      return { title: name === 'invitation-bot' ? 'Inviter le bot' : 'Panneau du bot', description: 'Panneau de gestion : ' + url };
    }
    case 'permissions-recommandees': {
      const me: any = g.members?.me;
      const need: Array<[string, bigint]> = [['Gérer les rôles', PermissionFlagsBits.ManageRoles], ['Gérer les salons', PermissionFlagsBits.ManageChannels], ['Gérer les messages', PermissionFlagsBits.ManageMessages], ['Expulser', PermissionFlagsBits.KickMembers], ['Bannir', PermissionFlagsBits.BanMembers]];
      const miss = me ? need.filter(([, bit]) => !me.permissions.has(bit)).map(([n]) => n) : need.map(([n]) => n);
      return { title: 'Permissions du bot', description: miss.length ? 'Permissions manquantes : **' + miss.join(', ') + '**.' : 'Toutes les permissions recommandées sont accordées au bot.' };
    }
    case 'securite-compte': {
      const mfa = Number(g.mfaLevel ?? 0);
      return { title: 'Sécurité', description: 'Double authentification obligatoire pour la modération sur ce serveur : ' + (mfa >= 1 ? '**oui**' : '**non** (active-la dans les paramètres du serveur)') + '. Ne partage jamais ton token et méfie-toi des liens de cadeau.' };
    }
    case 'regles-automod': case 'aide-automod': {
      const s = await msGet(gid, b + ':automod');
      return { title: 'Automod du serveur', description: s ? modLines(s) : 'Automod : aucun réglage spécifique, valeurs par défaut. Ajuste avec ' + p + 'automod.' };
    }
    case 'regles-antiraid': case 'aide-antiraid': {
      const s = await msGet(gid, b + ':antiraid');
      return { title: 'Antiraid du serveur', description: s ? modLines(s) : 'Antiraid : aucun réglage spécifique. Active avec ' + p + 'antiraid-activer.' };
    }
    case 'guide-roles': {
      const roles = [...g.roles.cache.values()] as any[];
      const managed = roles.filter((r) => r.managed).length;
      const top = roles.filter((r) => r.id !== g.id).sort((a, c) => c.position - a.position)[0];
      return { title: 'Organisation des rôles', description: 'Rôles : **' + roles.length + '** dont ' + managed + ' gérés par des intégrations. Rôle le plus haut : ' + (top ? '<@&' + top.id + '>' : 'aucun') + '.' };
    }
    case 'guide-salons': {
      const ch = [...g.channels.cache.values()] as any[];
      return { title: 'Organisation des salons', description: 'Salons : **' + ch.length + '** (' + ch.filter((c) => c.type === 0).length + ' textuels, ' + ch.filter((c) => c.type === 2).length + ' vocaux, ' + ch.filter((c) => c.type === 4).length + ' catégories).' };
    }
    case 'guide-logs': case 'aide-logs': {
      const cfg = await cfgOf(ctx);
      const fl = await msGet(gid, b + ':journalfl');
      return { title: 'Journalisation', description: 'Salon de journal : ' + (cfg?.logChannelId ? '<#' + cfg.logChannelId + '>' : '**non configuré**') + '. Options : ' + (fl ? Object.keys(fl).filter((k) => fl[k]).join(', ') || 'aucune active' : 'valeurs par défaut') + '.' };
    }
    case 'guide-bienvenue': case 'verifier-accueil': {
      const cfg = await cfgOf(ctx);
      const welcome = String(cfg?.welcomeText ?? '').replace('{membre}', ctx.member ? '<@' + (ctx.member as any).id + '>' : '{membre}').replace('{serveur}', g.name);
      return {
        title: 'Accueil',
        description: 'Salon d accueil : ' + (cfg?.welcomeChannelId ? '<#' + cfg.welcomeChannelId + '>' : '**non configuré**') + '. Message : ' + (welcome || 'aucun texte, utilise ' + p + 'bienvenue <texte>.'),
        v2Text: buildWelcomeV2Text({ channelId: cfg?.welcomeChannelId ?? null, message: welcome, prefix: p }),
      };
    }
    case 'guide-tickets': case 'aide-tickets': {
      const s = await msGet(gid, b + ':tickets');
      if (name === 'guide-tickets') return { title: 'Tickets', description: 'Réglages : ' + (s ? modLines(s) : 'aucun réglage spécifique') + '. Ouvre un ticket avec ' + p + 'ticket.' };
      const aideTickets = {
        title: 'Aide aux tickets',
        description: 'Ouvre, suis et ferme les demandes d’assistance du serveur.',
        fields: [
          { name: 'Ouvrir', value: p + 'ticket [sujet]', inline: true },
          { name: 'Lister', value: p + 'tickets-ouverts', inline: true },
          { name: 'Fermer', value: 'Bouton Fermer ou ' + p + 'close', inline: true },
          { name: 'Réglages', value: s ? modLines(s) : 'Aucun réglage spécifique.', inline: false },
        ],
        footer: 'Panneau de tickets : bouton d’ouverture, catégorie staff, archive.',
      };
      return { ...aideTickets, v2Text: buildTicketsPanelV2Text('aide-tickets', aideTickets) };
    }
    case 'verifier-journal': {
      if (!isStaff(ctx, PermissionFlagsBits.ManageGuild)) return { title: 'Journal', description: 'Permission Gérer le serveur requise.' };
      const cfg = await cfgOf(ctx);
      const ch = cfg?.logChannelId ? g.channels.cache.get(cfg.logChannelId) : null;
      if (!ch || !('send' in ch)) return { title: 'Journal', description: 'Aucun salon de journal valide. Configure-le avec ' + p + 'config.' };
      await ch.send({ embeds: [{ color: 0x2f62f0, title: 'Test du journal', description: 'Message de test envoyé par ' + (ctx.member ? '<@' + (ctx.member as any).id + '>' : 'le staff') + '.' }] }).catch(() => {});
      return {
        title: 'Journal',
        description: 'Message de test envoyé dans <#' + cfg.logChannelId + '>.',
        v2Text: buildJournalTestV2Text(cfg.logChannelId, ctx.member ? (ctx.member.user?.tag ?? null) : null),
      };
    }
    case 'info-sanction': {
      let out = '';
      try { const rows = await (prisma as any).sanction.groupBy({ by: ['type'], where: { guildId: gid }, _count: { _all: true } }); out = rows.map((r: any) => '- ' + r.type + ' : ' + r._count._all).join('\n'); } catch { out = ''; }
      return { title: 'Sanctions possibles', description: 'Avertissement, exclusion temporaire, expulsion, bannissement.' + (out ? '\nRépartition réelle sur ce serveur :\n' + out : '') };
    }
    case 'recidive': {
      let out = 'Aucun membre avec plusieurs sanctions sur 30 jours.';
      try { const rows = await (prisma as any).sanction.findMany({ where: { guildId: gid, createdAt: { gte: new Date(Date.now() - 30 * 86400000) } }, select: { userId: true } }); const c: any = {}; for (const r of rows) c[r.userId] = (c[r.userId] || 0) + 1; const top = Object.entries(c).filter(([, n]) => Number(n) > 1).sort((a: any, b: any) => b[1] - a[1]).slice(0, 5); if (top.length) out = 'Membres récidivistes (30 jours) :\n' + top.map(([id, n]) => '- <@' + id + '> : ' + n + ' sanctions').join('\n'); } catch { /* ignore */ }
      return { title: 'Récidive', description: out };
    }
    case 'procedure-ban': {
      let n = -1; try { const bans = await g.bans.fetch(); n = bans.size; } catch { /* perm */ }
      return { title: 'Bannissements', description: (n >= 0 ? 'Membres actuellement bannis : **' + n + '**. ' : '') + 'Procédure : preuve, raison écrite, second avis, bannissement puis trace au dossier.' };
    }
    case 'procedure-unban': {
      let out = ''; try { const bans = await g.bans.fetch(); out = bans.size ? 'Bannis : ' + [...bans.values()].slice(0, 8).map((x: any) => x.user.username).join(', ') + '.' : 'Aucun membre banni.'; } catch { out = 'Liste des bannis inaccessible (permission Bannir les membres requise).'; }
      return { title: 'Débannissement', description: out };
    }
    case 'procedure-signalement': {
      const open = await cnt('ticket', { botId: b, guildId: gid, status: 'open' });
      return { title: 'Signalement', description: 'Ouvre un ticket avec capture et identifiant du message. Tickets ouverts : **' + open + '**.' };
    }
    case 'qui-contacter': {
      const staff = [...g.members.cache.values()].filter((m: any) => m.permissions?.has?.(PermissionFlagsBits.ModerateMembers) && !m.user.bot).slice(0, 6);
      return { title: 'Qui contacter', description: staff.length ? 'Modérateurs joignables : ' + staff.map((m: any) => '<@' + m.id + '>').join(', ') + '.' : 'Aucun modérateur en cache. Ouvre un ticket avec ' + p + 'ticket.' };
    }
    case 'comment-configurer': {
      const cfg = await cfgOf(ctx);
      return { title: 'Configuration du serveur', description: 'Préfixe : **' + p + '**. Accueil : ' + (cfg?.welcomeChannelId ? 'oui' : 'non') + '. Journal : ' + (cfg?.logChannelId ? 'oui' : 'non') + '. Autorole : ' + (cfg?.autoRoleId ? 'oui' : 'non') + '. Automod : ' + (cfg?.automod ? 'activé' : 'désactivé') + '. Ouvre ' + p + 'config pour régler.' };
    }
    case 'roles-reaction': case 'rolemenu-aide': {
      const me: any = g.members?.me; const top = me?.roles?.highest?.position ?? 0;
      const ok = [...g.roles.cache.values()].filter((r: any) => r.id !== g.id && !r.managed && r.position < top).length;
      return { title: 'Menus de rôles', description: 'Rôles que le bot peut attribuer ici : **' + ok + '**. Publie un menu avec ' + p + 'rolemenu.' };
    }
    case 'sauvegarde': {
      if (!isStaff(ctx, PermissionFlagsBits.ManageGuild)) return { title: 'Sauvegarde', description: 'Permission Gérer le serveur requise.' };
      const cfg = await cfgOf(ctx);
      let mods: any[] = []; try { mods = await (prisma as any).moduleSettings.findMany({ where: { guildId: gid } }); } catch { /* ignore */ }
      const payload = { at: new Date().toISOString(), cfg, mods };
      await msSet(gid, '__backup__:' + b, payload);
      return {
        title: 'Sauvegarde effectuée',
        description: 'Sauvegarde enregistrée pour ce serveur.',
        fields: [
          { name: 'Configuration', value: cfg ? 'Enregistrée' : 'Absente', inline: true },
          { name: 'Réglages modules', value: String(mods.length), inline: true },
          { name: 'Restauration', value: 'Lance ' + p + 'restaurer.', inline: false },
        ],
        footer: 'Sauvegarde locale du serveur',
      };
    }
    case 'restaurer': {
      if (!isStaff(ctx, PermissionFlagsBits.ManageGuild)) return { title: 'Restauration', description: 'Permission Gérer le serveur requise.' };
      const bk = await msGet(gid, '__backup__:' + b);
      if (!bk?.at) return { title: 'Restauration', description: 'Aucune sauvegarde. Lance d abord ' + p + 'sauvegarde.' };
      let n = 0; try { for (const m of bk.mods || []) { if (m.moduleId === '__backup__:' + b) continue; await msSet(gid, m.moduleId, m.settings); n++; } } catch { /* ignore */ }
      return { title: 'Restauration effectuée', description: 'Sauvegarde du ' + String(bk.at).slice(0, 16).replace('T', ' ') + ' restaurée : **' + n + '** réglages de modules.' };
    }
    case 'connecteur': {
      const [action, key, ...rest] = text(ctx).split(/\s+/);
      const store = (await msGet(gid, '__connectors__:' + b)) || { items: {} };
      if (!action || action === 'liste') return { title: 'Connecteurs', description: formatConnectors(store.items, 'Aucun connecteur. Ajoute avec ' + p + 'connecteur ajouter <nom> <valeur>.') };
      if (!isStaff(ctx, PermissionFlagsBits.ManageGuild)) return { title: 'Connecteurs', description: 'Permission Gérer le serveur requise.' };
      if (action === 'ajouter' && key) { store.items[key] = rest.join(' ') || 'actif'; await msSet(gid, '__connectors__:' + b, store); return { title: 'Connecteur ajouté', description: '**' + key + '** enregistré.' }; }
      if (action === 'retirer' && key) { delete store.items[key]; await msSet(gid, '__connectors__:' + b, store); return { title: 'Connecteur retiré', description: '**' + key + '** supprimé.' }; }
      return { title: 'Connecteurs', description: 'Utilise : ' + p + 'connecteur ajouter <nom> <valeur>, ' + p + 'connecteur retirer <nom>, ' + p + 'connecteur liste.' };
    }
    case 'statistiques': {
      const sanctions = await cnt('sanction', { guildId: gid }); const tickets = await cnt('ticket', { guildId: gid }); const giveaways = await cnt('giveaway', { guildId: gid });
      const members = Number(g.memberCount ?? 0) || 0;
      return {
        title: 'Statistiques du serveur',
        description: 'Membres : **' + (g.memberCount ?? 0) + '**. Sanctions : **' + sanctions + '**. Tickets : **' + tickets + '**. Tirages : **' + giveaways + '**.',
        v2Text: buildStatisticsV2Text({ guildName: g.name, members, sanctions, tickets, giveaways }),
      };
    }
    case 'etat-modules': {
      let rows: any[] = []; try { rows = await (prisma as any).botModule.findMany({ where: { botId: b } }); } catch { /* ignore */ }
      return { title: 'Modules du bot', description: rows.length ? rows.map((r: any) => (r.enabled ? '🟢' : '🔴') + ' ' + r.name).join('\n') : 'Aucun réglage de module enregistré pour ce bot.' };
    }
    case 'couper-module': {
      if (!isStaff(ctx, PermissionFlagsBits.ManageGuild)) return { title: 'Modules', description: 'Permission Gérer le serveur requise.' };
      const n = text(ctx).trim().toLowerCase(); if (!n) return { title: 'Modules', description: 'Indique un module : ' + p + 'couper-module <nom>.' };
      const cur = await (prisma as any).botModule.findUnique({ where: { botId_name: { botId: b, name: n } } }).catch(() => null);
      const on = cur ? !cur.enabled : false;
      await (prisma as any).botModule.upsert({ where: { botId_name: { botId: b, name: n } }, update: { enabled: on }, create: { botId: b, name: n, enabled: on } }).catch(() => {});
      return { title: 'Module ' + n, description: on ? 'Module activé.' : 'Module désactivé.' };
    }
    case 'relancer-bot': {
      if (!isStaff(ctx, PermissionFlagsBits.ManageGuild)) return { title: 'Relance', description: 'Permission Gérer le serveur requise.' };
      const hook = process.env.DEPLOY_HOOK_URL;
      if (!hook) return { title: 'Relance', description: 'Relance automatique non configurée. Le bot tourne depuis ' + Math.floor(ctx.uptimeSec / 60) + ' min.' };
      try { await fetch(hook, { method: 'POST' }).catch(() => {}); return { title: 'Relance demandée', description: 'Le redéploiement est déclenché ; le bot revient dans environ une minute.' }; } catch { return { title: 'Relance', description: 'Impossible de déclencher le redéploiement.' }; }
    }
    case 'voir-journal': {
      let out = ''; try { const rows = await (prisma as any).botEvent.findMany({ where: { botId: b }, take: 5 }); out = rows.map((r: any) => '- ' + r.kind + ' : ' + String(r.message).slice(0, 90)).join('\n'); } catch { out = ''; }
      return { title: 'Journal du bot', description: out || 'Aucun événement enregistré.' };
    }
    case 'diagnostic-serveur': {
      const cfg = await cfgOf(ctx); const me: any = g.members?.me; const checks: string[] = [];
      const permChecks: Array<[string, bigint]> = [
        ['Gérer les rôles', PermissionFlagsBits.ManageRoles],
        ['Gérer les salons', PermissionFlagsBits.ManageChannels],
        ['Gérer les messages', PermissionFlagsBits.ManageMessages],
        ['Expulser', PermissionFlagsBits.KickMembers],
        ['Bannir', PermissionFlagsBits.BanMembers],
        ['Intégrer des liens', PermissionFlagsBits.EmbedLinks],
        ['Voir l’historique', PermissionFlagsBits.ReadMessageHistory],
      ];
      for (const [label, bit] of permChecks) checks.push((me?.permissions?.has?.(bit) ? '✅' : '❌') + ' Permission : ' + label);
      const missingRefs: string[] = [];
      if (cfg?.logChannelId && !g.channels.cache.has(cfg.logChannelId)) missingRefs.push('salon de journal supprimé (' + cfg.logChannelId + ')');
      if (cfg?.welcomeChannelId && !g.channels.cache.has(cfg.welcomeChannelId)) missingRefs.push('salon d’accueil supprimé (' + cfg.welcomeChannelId + ')');
      if (cfg?.autoRoleId && !g.roles.cache.has(cfg.autoRoleId)) missingRefs.push('rôle automatique supprimé (' + cfg.autoRoleId + ')');
      checks.push((cfg?.logChannelId && g.channels.cache.has(cfg.logChannelId) ? '✅' : '❌') + ' Salon de journal');
      checks.push((cfg?.welcomeChannelId && g.channels.cache.has(cfg.welcomeChannelId) ? '✅' : '❌') + ' Salon d accueil');
      checks.push((cfg?.autoRoleId ? (g.roles.cache.has(cfg.autoRoleId) ? '✅' : '❌') : '⚪') + ' Rôle automatique');
      const botPos = Number(me?.roles?.highest?.position ?? 0);
      const autoRole = cfg?.autoRoleId ? g.roles.cache.get(cfg.autoRoleId) : null;
      if (autoRole) checks.push((botPos > Number(autoRole.position ?? 0) ? '✅' : '❌') + ' Hiérarchie : le rôle du bot doit être au-dessus du rôle automatique');
      const p = ctx.partners;
      const partnerLine = p
        ? (p.configured ? (p.connected ? '✅ Connectée' : '⚠️ Configurée mais non connectée') + ' · clé ' + (p.keyMasked ?? 'masquée') : '⚪ Non configurée (aucune clé VH_PARTNER_KEY)') + (p.lastError ? ' · dernière erreur : ' + String(p.lastError).slice(0, 120) : '')
        : '⚪ Runtime Partenariats indisponible dans ce contexte';
      const botLine = ctx.botName + ' · ping ' + ctx.pingMs + ' ms · ' + ctx.uptimeSec + ' s';
      return {
        title: 'Diagnostic du serveur',
        description: checks.join('\n'),
        fields: [
          { name: 'Références mortes', value: missingRefs.length ? missingRefs.join('\n') : 'Aucune', inline: false },
          { name: 'API Partenariats', value: partnerLine, inline: false },
          { name: 'Bot', value: botLine, inline: true },
        ],
        footer: 'Diagnostic serveur — aucune clé secrète affichée',
        v2Text: buildDiagnosticV2Text({
          guildName: g.name,
          checks,
          deadRefs: missingRefs,
          partnerLine,
          botLine,
        }),
      };
    }
    case 'aide-roles-temp':
      return { title: 'Rôles temporaires', description: 'Attribue un rôle pour une durée limitée avec ' + p + 'role-temporaire <membre> <rôle> <minutes>. Le retrait est automatique à l échéance.' };
    case 'aide-vocal': {
      const ch = [...g.channels.cache.values()].filter((c: any) => c.type === 2) as any[];
      const inVoice = ch.reduce((n, c) => n + (c.members?.size ?? 0), 0);
      return { title: 'Salons vocaux', description: 'Salons vocaux : **' + ch.length + '**, membres connectés : **' + inVoice + '**.' };
    }
    case 'aide-economie': {
      const r = await msGet('eco:' + gid, '__shop__');
      const items: any[] = Array.isArray(r?.items) ? r.items : [];
      return { title: 'Économie et boutique', description: 'Articles en boutique : **' + items.length + '**' + (items.length ? ' (' + items.slice(0, 8).map((i: any) => i.name + ' ' + i.price).join(', ') + ')' : '') + '. Achète avec ' + p + 'boutique-acheter <nom>.' };
    }
    case 'aide-giveaway': {
      const n = await cnt('giveaway', { botId: b, guildId: gid, ended: false });
      return { title: 'Tirages au sort', description: 'Tirages en cours : **' + n + '**. Lance un tirage avec ' + p + 'giveaway.' };
    }
    case 'aide-sondages':
      return { title: 'Sondages', description: 'Lance un sondage avec ' + p + 'sondage <question>. Le bot publie le message et ajoute les réactions de vote.' };
    case 'aide-annonces':
      return { title: 'Annonces', description: 'Envoie une annonce avec ' + p + 'annonce <texte>. Le bot vérifie la permission Gérer les messages dans le salon.' };
    case 'aide-modmail':
      const modmailText = 'Aucun module modmail actif sur ce bot. Les messages privés arrivent en ticket : ' + p + 'ticket.';
      return { title: 'Modmail', description: modmailText, v2Text: buildModmailV2Text(modmailText) };
    case 'aide-formulaires':
      return { title: 'Formulaires', description: 'Aucun module de formulaire actif sur ce bot. Ouvre un ticket avec ' + p + 'ticket pour un dossier complet.' };
    default:
      return { title: name, description: 'Commande disponible. Tape ' + p + 'aide pour la liste.' };
  }
}

// Commandes ajoutees par lot : conversions, texte, calculs et economie persistante.
add('remise', 'Outils', 'Calcule un prix après remise.', async (ctx) => { const p=num(ctx,0),r=num(ctx,1); if(!isFinite(p)||!isFinite(r)) return {title:'Remise',description:'prix et pourcentage, par exemple : remise 89 30.'}; return {title:'Remise de '+r+' %',description:'Prix initial : '+p.toFixed(2)+'\nRemise : '+(p*r/100).toFixed(2)+'\nNouveau prix : '+(p*(1-r/100)).toFixed(2)}; });
add('mediane', 'Outils', 'Donne la médiane des nombres donnés.', async (ctx) => { const v=ctx.args.map((x)=>Number(String(x).replace(',','.'))).filter((x)=>isFinite(x)).sort((a,b)=>a-b); if(!v.length) return {title:'Médiane',description:'Donne des nombres : mediane 3 9 4.'}; const m=Math.floor(v.length/2); const r=v.length%2?(v[m] ?? 0):((v[m-1] ?? 0)+(v[m] ?? 0))/2; return {title:'Médiane',description:'Médiane : '+r}; });
add('min-max', 'Outils', 'Donne le plus petit et le plus grand.', async (ctx) => { const v=ctx.args.map((x)=>Number(String(x).replace(',','.'))).filter((x)=>isFinite(x)); if(!v.length) return {title:'Min et max',description:'Donne des nombres : min-max 4 19 7.'}; return {title:'Min et max',description:'Plus petit : '+Math.min(...v)+'\nPlus grand : '+Math.max(...v)}; });
add('tirage-au-sort', 'Jeux', 'Tire un nom au hasard dans une liste.', async (ctx) => { const l=text(ctx).split(/[,;]/).map((s)=>s.trim()).filter(Boolean); if(l.length<2) return {title:'Tirage au sort',description:'Donne au moins deux noms séparés par des virgules.'}; return {title:'Tirage au sort',description:'**'+l[Math.floor(Math.random()*l.length)]+'** sur '+l.length+' participants.'}; });
add('melanger', 'Jeux', 'Mélange une liste.', async (ctx) => { const l=text(ctx).split(/[,;]/).map((s)=>s.trim()).filter(Boolean); if(l.length<2) return {title:'Mélange',description:'Donne une liste séparée par des virgules.'}; for(let i=l.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));const tmp=l[i] as string; l[i]=l[j] as string; l[j]=tmp;} return {title:'Liste mélangée',description:l.join(' · ')}; });
add('fibonacci', 'Outils', 'Donne les premiers nombres de Fibonacci.', async (ctx) => { const n=Math.max(1,Math.min(30,isFinite(num(ctx,0))?num(ctx,0):10)); const s=[0,1]; while(s.length<n)s.push((s[s.length-1] ?? 0)+(s[s.length-2] ?? 0)); return {title:'Fibonacci',description:s.slice(0,n).join(', ')}; });
add('nombre-premier', 'Outils', 'Dit si un nombre est premier.', async (ctx) => { const n=Math.floor(num(ctx,0)); if(!isFinite(n)||n<2) return {title:'Nombre premier',description:'Donne un entier supérieur à 1.'}; for(let i=2;i*i<=n;i++)if(n%i===0) return {title:'Nombre premier',description:n+' n est pas premier, il est divisible par '+i+'.'}; return {title:'Nombre premier',description:n+' est premier.'}; });
add('ppcm', 'Outils', 'Donne le plus petit commun multiple.', async (ctx) => { let a=Math.abs(Math.floor(num(ctx,0))),b=Math.abs(Math.floor(num(ctx,1))); if(!isFinite(a)||!isFinite(b)||a===0||b===0) return {title:'PPCM',description:'Deux entiers non nuls : ppcm 12 18.'}; let x=a,y=b; while(y){[x,y]=[y,x%y];} return {title:'PPCM',description:String(a*b/x)}; });
add('hexadecimal', 'Outils', 'Convertit un nombre en hexadécimal.', async (ctx) => { const n=Math.floor(num(ctx,0)); if(!isFinite(n)) return {title:'Hexadécimal',description:'hexadecimal 255.'}; return {title:'Hexadécimal',description:String(n)+' = '+n.toString(16).toUpperCase()}; });
add('romain', 'Outils', 'Convertit un nombre en chiffres romains.', async (ctx) => { let n=Math.floor(num(ctx,0)); if(!isFinite(n)||n<1||n>3999) return {title:'Chiffres romains',description:'Un entier de 1 à 3999 : romain 1994.'}; const t: Array<[number, string]>=[[1000,'M'],[900,'CM'],[500,'D'],[400,'CD'],[100,'C'],[90,'XC'],[50,'L'],[40,'XL'],[10,'X'],[9,'IX'],[5,'V'],[4,'IV'],[1,'I']]; let s=''; for(const [v,r] of t){while(n>=v){s+=r;n-=v;}} return {title:'Chiffres romains',description:s}; });
add('cesar', 'Outils', 'Chiffre un texte avec le décalage de César.', async (ctx) => { const p=text(ctx).split(' '); const d=Number(p[p.length-1]); const src=isFinite(d)?p.slice(0,-1).join(' '):text(ctx); const k=isFinite(d)?((d%26)+26)%26:3; if(!src) return {title:'Chiffre de César',description:'cesar bonjour 3.'}; const out=src.replace(/[a-z]/gi,(c)=>{const b=c<='Z'?65:97; return String.fromCharCode((c.charCodeAt(0)-b+k)%26+b);}); return {title:'César, décalage '+k,description:out}; });
add('camel-case', 'Outils', 'Transforme un texte en camelCase.', async (ctx) => { const s=text(ctx); if(!s) return {title:'camelCase',description:'Donne un texte.'}; const p=s.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim().split(' '); return {title:'camelCase',description:p.map((x,i)=>i?x.charAt(0).toUpperCase()+x.slice(1):x).join('')}; });
add('snake-case', 'Outils', 'Transforme un texte en snake_case.', async (ctx) => { const s=text(ctx); if(!s) return {title:'snake_case',description:'Donne un texte.'}; return {title:'snake_case',description:s.toLowerCase().replace(/[^a-z0-9]+/g,'_').replace(/^_|_$/g,'')}; });
add('initiales', 'Outils', 'Donne les initiales d un nom.', async (ctx) => { const s=text(ctx); if(!s) return {title:'Initiales',description:'Donne un nom complet.'}; return {title:'Initiales',description:s.split(/\s+/).map((w)=>w.charAt(0).toUpperCase()).join('')}; });
add('doublons', 'Outils', 'Repère les doublons d une liste.', async (ctx) => { const l=text(ctx).split(/[,;]/).map((s)=>s.trim()).filter(Boolean); if(!l.length) return {title:'Doublons',description:'Donne une liste séparée par des virgules.'}; const seen=new Set(),dup=new Set(); for(const x of l){ if(seen.has(x.toLowerCase()))dup.add(x); seen.add(x.toLowerCase()); } return {title:'Doublons',description:dup.size?Array.from(dup).join(' · '):'Aucun doublon.'}; });
add('acronyme', 'Outils', 'Fabrique un acronyme à partir d une expression.', async (ctx) => { const s=text(ctx); if(!s) return {title:'Acronyme',description:'Donne une expression.'}; return {title:'Acronyme',description:s.split(/\s+/).filter((w)=>w.length>2).map((w)=>w.charAt(0).toUpperCase()).join('')}; });
add('anagramme', 'Outils', 'Dit si deux mots sont des anagrammes.', async (ctx) => { const a=(ctx.args[0]||'').toLowerCase().replace(/[^a-z]/g,''),b=(ctx.args[1]||'').toLowerCase().replace(/[^a-z]/g,''); if(!a||!b) return {title:'Anagrammes',description:'Deux mots : anagramme chien niche.'}; return {title:'Anagrammes',description:a.split('').sort().join('')===b.split('').sort().join('')?'Oui, ce sont des anagrammes.':'Non, ce ne sont pas des anagrammes.'}; });
add('pourboire', 'Outils', 'Calcule un pourboire et le total.', async (ctx) => { const m=num(ctx,0),p=isFinite(num(ctx,1))?num(ctx,1):15; if(!isFinite(m)) return {title:'Pourboire',description:'Montant et pourcentage : pourboire 45 15.'}; return {title:'Pourboire de '+p+' %',description:'Pourboire : '+(m*p/100).toFixed(2)+'\nTotal : '+(m*(1+p/100)).toFixed(2)}; });
add('partage', 'Outils', 'Partage une somme entre plusieurs personnes.', async (ctx) => { const m=num(ctx,0),n=Math.max(1,Math.floor(num(ctx,1))); if(!isFinite(m)||!isFinite(n)) return {title:'Partage',description:'Montant puis nombre de personnes : partage 120 4.'}; return {title:'Partage',description:(m/n).toFixed(2)+' par personne, reste '+(m%n).toFixed(2)+'.'}; });
add('variation', 'Outils', 'Calcule une hausse ou une baisse en pourcentage.', async (ctx) => { const a=num(ctx,0),b=num(ctx,1); if(!isFinite(a)||!isFinite(b)||a===0) return {title:'Variation',description:'Valeur de départ puis valeur finale : variation 80 100.'}; const v=(b-a)/a*100; return {title:'Variation',description:(v>=0?'Hausse de ':'Baisse de ')+Math.abs(v).toFixed(2)+' %.'}; });
add('echeance', 'Outils', 'Ajoute des jours à une date.', async (ctx) => { const d=new Date((ctx.args[0]||'')+'T12:00:00'),n=num(ctx,1); if(isNaN(d.getTime())||!isFinite(n)) return {title:'Échéance',description:'Une date et un nombre de jours : echeance 2026-12-19 30.'}; d.setDate(d.getDate()+n); return {title:'Échéance',description:d.toISOString().slice(0,10)}; });
add('semaine', 'Outils', 'Donne le jour et le numéro de semaine d une date.', async (ctx) => { const d=new Date((ctx.args[0]||'')+'T12:00:00'); if(isNaN(d.getTime())) return {title:'Semaine',description:'Une date au format 2026-12-19.'}; const j=['dimanche','lundi','mardi','mercredi','jeudi','vendredi','samedi'][d.getDay()]; const t=new Date(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())); t.setUTCDate(t.getUTCDate()+4-(t.getUTCDay()||7)); const s=Math.ceil(((t.getTime()-Date.UTC(t.getUTCFullYear(),0,1))/86400000+1)/7); return {title:'Semaine',description:j+' '+d.toLocaleDateString('fr-FR')+', semaine '+s+'.'}; });
add('dernieres-sanctions', 'Moderation', 'Affiche les dernières sanctions du serveur.', async (ctx) => { const r=await prisma.sanction.findMany({where:{guildId:guild(ctx).id},orderBy:{createdAt:'desc'},take:8}).catch(()=>[]); return {title:'Dernières sanctions',description:r.length?r.map((s)=>'#'+((s as any).caseNumber ?? '?')+' · <@'+s.userId+'> · '+s.type+' · '+s.createdAt.toLocaleDateString('fr-FR')+(s.reason?' · '+s.reason:'')).join('\n'):'Aucune sanction enregistrée.'}; });
add('ma-fiche', 'Membres', 'Résume ton activité enregistrée sur ce serveur.', async (ctx) => { const s=await prisma.sanction.count({where:{guildId:guild(ctx).id,userId:(ctx.member as any).id}}).catch(()=>0); const t=await prisma.ticket.count({where:{guildId:guild(ctx).id,userId:(ctx.member as any).id}}).catch(()=>0); return {title:'Ta fiche',description:'Sanctions : '+s+'\nTickets ouverts : '+t+'\nCompte créé : '+((ctx.member as any).joinedAt?(ctx.member as any).joinedAt.toLocaleDateString('fr-FR'):'inconnu')}; });

// Economie : solde, quotidien, transferts, boutique. Stockage en base, sans migration.
const ECO_SCOPE = (guildId: string) => 'eco:' + guildId;
add('solde', 'Jeux', 'Affiche ton solde ou celui d un membre.', async (ctx) => { const who=(ctx.args[0]||'').replace(/[^0-9]/g,'')||(ctx.member as any).id; const r=await prisma.moduleSettings.findUnique({where:{guildId_moduleId:{guildId:'eco:'+guild(ctx).id,moduleId:who}}}).catch(()=>null); const v=r?((r.settings??{}) as any):null; const b=Number(v?.balance)||0; return {title:'Solde',description:'<@'+who+'> possède **'+b+'** pièces.'}; });
add('daily', 'Jeux', 'Récupère ta récompense quotidienne.', async (ctx) => { const gid='eco:'+guild(ctx).id,uid=(ctx.member as any).id; const r=await prisma.moduleSettings.findUnique({where:{guildId_moduleId:{guildId:gid,moduleId:uid}}}).catch(()=>null); const v=r?((r.settings??{}) as any):null; const b=Number(v?.balance)||0,last=Number(v?.last)||0; const wait=22*3600000; if(Date.now()-last<wait){const h=Math.ceil((wait-(Date.now()-last))/3600000); return {title:'Récompense quotidienne',description:'Déjà récupérée. Reviens dans '+h+' h.'};} const gain=100; await prisma.moduleSettings.upsert({where:{guildId_moduleId:{guildId:gid,moduleId:uid}},update:{settings:{balance:b+gain,last:Date.now()} as any},create:{guildId:gid,moduleId:uid,settings:{balance:gain,last:Date.now()} as any}}).catch(()=>{}); return {title:'Récompense quotidienne',description:'+'+gain+' pièces. Nouveau solde : **'+(b+gain)+'**.'}; });
add('payer', 'Jeux', 'Transfère des pièces à un membre.', async (ctx) => { const who=(ctx.args[0]||'').replace(/[^0-9]/g,''); const amount=Math.floor(Number(String(ctx.args[1]||'').replace(',','.'))); if(!who||!isFinite(amount)||amount<=0) return {title:'Transfert',description:'Mentionne un membre puis un montant : payer @nom 50.'}; if(who===(ctx.member as any).id) return {title:'Transfert',description:'Tu ne peux pas te payer toi-même.'}; const gid='eco:'+guild(ctx).id; const rd=await prisma.moduleSettings.findUnique({where:{guildId_moduleId:{guildId:gid,moduleId:(ctx.member as any).id}}}).catch(()=>null); const bd=Number(((rd?.settings??{}) as any)?.balance)||0; if(bd<amount) return {title:'Transfert',description:'Solde insuffisant : tu as **'+bd+'** pièces.'}; const rr=await prisma.moduleSettings.findUnique({where:{guildId_moduleId:{guildId:gid,moduleId:who}}}).catch(()=>null); const br=Number(((rr?.settings??{}) as any)?.balance)||0; await prisma.moduleSettings.upsert({where:{guildId_moduleId:{guildId:gid,moduleId:(ctx.member as any).id}},update:{settings:{balance:bd-amount} as any},create:{guildId:gid,moduleId:(ctx.member as any).id,settings:{balance:0} as any}}).catch(()=>{}); await prisma.moduleSettings.upsert({where:{guildId_moduleId:{guildId:gid,moduleId:who}},update:{settings:{balance:br+amount} as any},create:{guildId:gid,moduleId:who,settings:{balance:amount} as any}}).catch(()=>{}); return {title:'Transfert',description:amount+' pièces envoyées à <@'+who+'>. Ton solde : **'+(bd-amount)+'**.'}; });
add('riche', 'Jeux', 'Affiche les plus gros soldes du serveur.', async (ctx) => { const rows=await prisma.moduleSettings.findMany({where:{guildId:'eco:'+guild(ctx).id},take:200}).catch(()=>[]); const l=rows.map((r)=>({id:r.moduleId,b:Number(((r.settings??{}) as any)?.balance)||0})).filter((x)=>x.b>0).sort((a,b)=>b.b-a.b).slice(0,10); return {title:'Classement des soldes',description:l.length?l.map((x,i)=>(i+1)+'. <@'+x.id+'> — **'+x.b+'**').join('\n'):'Personne n a encore de pièces.'}; });
add('boutique', 'Jeux', 'Affiche la boutique du serveur.', async (ctx) => { const r=await prisma.moduleSettings.findUnique({where:{guildId_moduleId:{guildId:'eco:'+guild(ctx).id,moduleId:'__shop__'}}}).catch(()=>null); const items=(((r?.settings??{}) as any)?.items??[]) as any[]; return {title:'Boutique',description:items.length?items.map((i)=>'**'+i.name+'** — '+i.price+' pièces'+(i.stock!==null&&i.stock!==undefined?' · stock '+i.stock:'')).join('\n'):'Boutique vide. Un administrateur peut ajouter un article avec boutique-ajouter.'}; });
add('boutique-ajouter', 'Administration', 'Ajoute un article à la boutique.', async (ctx) => {
  const g = guild(ctx);
  if (!g) return boundedNotice('Serveur uniquement', 'Ajoute un article depuis un serveur.');
  const parsed = parseShopItemInput(text(ctx));
  if (!parsed.ok) return boundedNotice('Ajouter un article', parsed.description);
  const gid = 'eco:' + g.id;
  const loaded = await attemptDiscordAction(() => prisma.moduleSettings.findUnique({ where: { guildId_moduleId: { guildId: gid, moduleId: '__shop__' } } }));
  if (!loaded.ok) return storageFailureEmbed('Boutique indisponible', 'La boutique n a pas pu etre lue. Reessaie dans un instant.');
  const items = ((((loaded.value?.settings ?? {}) as any)?.items ?? []) as any[]).slice(0, SHOP_MAX_ITEMS);
  if (items.length >= SHOP_MAX_ITEMS) return boundedNotice('Boutique pleine', 'La boutique contient deja ' + SHOP_MAX_ITEMS + ' articles maximum.');
  if (items.some((i) => String(i.name).toLowerCase() === parsed.name.toLowerCase())) return boundedNotice('Article deja present', 'Cet article existe deja dans la boutique.');
  const next = [...items, { name: parsed.name, price: parsed.price }];
  const saved = await attemptDiscordAction(() => prisma.moduleSettings.upsert({
    where: { guildId_moduleId: { guildId: gid, moduleId: '__shop__' } },
    update: { settings: { items: next } as any },
    create: { guildId: gid, moduleId: '__shop__', settings: { items: next } as any },
  }));
  if (!saved.ok) return storageFailureEmbed('Ajout impossible', 'La boutique n a pas pu etre enregistree. Reessaie dans un instant.');
  return buildShopAddedEmbed(parsed.name, parsed.price, next.length);
});
add('boutique-acheter', 'Jeux', 'Achète un article de la boutique.', async (ctx) => { const name=text(ctx).trim(); if(!name) return {title:'Achat',description:'boutique-acheter Carte cadeau'}; const gid='eco:'+guild(ctx).id; const rs=await prisma.moduleSettings.findUnique({where:{guildId_moduleId:{guildId:gid,moduleId:'__shop__'}}}).catch(()=>null); const items=((((rs?.settings??{}) as any)?.items??[]) as any[]); const it=items.find((i)=>String(i.name).toLowerCase()===name.toLowerCase()); if(!it) return {title:'Achat',description:'Article introuvable dans la boutique.'}; const rd=await prisma.moduleSettings.findUnique({where:{guildId_moduleId:{guildId:gid,moduleId:(ctx.member as any).id}}}).catch(()=>null); const b=Number(((rd?.settings??{}) as any)?.balance)||0; if(b<it.price) return {title:'Achat',description:'Il te manque '+(it.price-b)+' pièces.'}; await prisma.moduleSettings.upsert({where:{guildId_moduleId:{guildId:gid,moduleId:(ctx.member as any).id}},update:{settings:{balance:b-it.price} as any},create:{guildId:gid,moduleId:(ctx.member as any).id,settings:{balance:0} as any}}).catch(()=>{}); return {title:'Achat effectué',description:'**'+it.name+'** pour '+it.price+' pièces. Nouveau solde : **'+(b-it.price)+'**.'}; });
