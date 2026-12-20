/** Acquitte immédiatement une interaction avant de construire un panneau coûteux. */
export interface AckUpdateInteraction {
  deferUpdate(): Promise<unknown>;
  editReply(payload: any): Promise<unknown>;
}

export interface AckReplyInteraction {
  deferReply(options?: any): Promise<unknown>;
  editReply(payload: any): Promise<unknown>;
}

export async function ackUpdateThenEdit<T>(
  interaction: AckUpdateInteraction,
  build: () => Promise<T | null>,
): Promise<T | null> {
  await interaction.deferUpdate().catch(() => {});
  const payload = await build().catch(() => null);
  if (payload) await interaction.editReply(payload).catch(() => {});
  return payload;
}

export async function ackReplyThenEdit<T>(
  interaction: AckReplyInteraction,
  options: any,
  build: () => Promise<T | null>,
): Promise<T | null> {
  await interaction.deferReply(options).catch(() => {});
  const payload = await build().catch(() => null);
  if (payload) await interaction.editReply(payload).catch(() => {});
  return payload;
}
