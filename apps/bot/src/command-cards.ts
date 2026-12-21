import type { EmbedSpec } from './commands';
import { resolveEmbedDomain } from './embed-charter';
import { createPanelCard, panelPayload, type PanelPayload } from './panel-kit';

/** Rend une reponse de commande comme une carte panel-kit (charte, whitelabel, champs normalises). */
export function commandCardPayload(spec: EmbedSpec, category?: string): PanelPayload {
  const domain = resolveEmbedDomain(category ?? spec.domain ?? spec.title);
  const card = createPanelCard({
    title: spec.title,
    description: spec.description,
    fields: spec.fields,
    footer: spec.footer,
    domain,
  });
  return panelPayload(card);
}
