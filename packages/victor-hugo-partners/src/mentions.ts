/** Neutralise les mentions de masse dans un texte destiné à Discord. */
export function neutralizeMassMentions(value: unknown): string {
  return String(value ?? '').replace(/@(everyone|here)\b/gi, (_match: string, word: string) => '@\u200b' + word);
}
