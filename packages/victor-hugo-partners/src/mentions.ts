/** Neutralise @everyone et @here (via U+200B) ; @everyone2 et les autres @ restent intacts. */
export function neutralizeMassMentions(value: unknown): string {
  return String(value ?? '').replace(/@(everyone|here)\b/gi, (_match: string, word: string) => '@\u200b' + word);
}
