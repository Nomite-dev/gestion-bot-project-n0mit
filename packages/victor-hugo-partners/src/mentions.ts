/** Neutralise uniquement @everyone et @here (via U+200B), sans toucher aux autres @ ni aux emails. */
export function neutralizeMassMentions(value: unknown): string {
  return String(value ?? '').replace(/(^|[^\w])@(everyone|here)\b/gi, (_match: string, prefix: string, word: string) => prefix + '@\u200b' + word);
}
