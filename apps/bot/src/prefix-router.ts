export interface PrefixRoute {
  name: string;
  args: string[];
}

/** Découpe une commande préfixée Discord (?partenariat VH-8HHWMJ) sans ambiguïté. */
export function routePrefixMessage(content: string, prefix: string): PrefixRoute | null {
  if (!prefix || typeof content !== 'string' || !content.startsWith(prefix)) return null;
  const body = content.slice(prefix.length).trim();
  if (!body) return null;
  const [name, ...args] = body.split(/\s+/);
  if (!name) return null;
  return { name: name.toLowerCase(), args };
}
