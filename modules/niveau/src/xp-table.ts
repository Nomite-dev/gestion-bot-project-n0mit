/** Détecte l'absence de la table XP (mapping Prisma ou migration non appliquée). */
export function isMissingXpTableError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /(?:table|relation)\s+[`"']?(?:public\.)?(?:levels|Level)[`"']?\s+does not exist/i.test(msg);
}
