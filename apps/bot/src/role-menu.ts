export const ROLE_MENU_MAX_OPTIONS = 25;
export const ROLE_MENU_MAX_SELECT = 5;

export interface RoleMenuRoleLike {
  id: string;
  name: string;
  position: number;
  managed?: boolean | null;
}

/** Rôles proposés dans le menu : hors @everyone et rôles gérés, du plus haut au plus bas, plafonnés à 25 options. */
export function roleMenuRoles<T extends RoleMenuRoleLike>(roles: Iterable<T>, guildId?: string): T[] {
  const out: T[] = [];
  for (const role of roles) {
    if (guildId && role.id === guildId) continue;
    if (role.managed) continue;
    out.push(role);
  }
  out.sort((a, b) => b.position - a.position);
  return out.slice(0, ROLE_MENU_MAX_OPTIONS);
}

export interface RoleTogglePlan {
  toAdd: string[];
  toRemove: string[];
}

/** Un rôle déjà porté est retiré, sinon il est ajouté ; au maximum 5 rôles par sélection, doublons ignorés. */
export function planRoleToggle(currentRoleIds: Iterable<string>, selectedRoleIds: readonly string[], maxSelect: number = ROLE_MENU_MAX_SELECT): RoleTogglePlan {
  const current = new Set(currentRoleIds);
  const toAdd: string[] = [];
  const toRemove: string[] = [];
  const seen = new Set<string>();
  for (const id of selectedRoleIds.slice(0, Math.max(0, maxSelect))) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    if (current.has(id)) toRemove.push(id);
    else toAdd.push(id);
  }
  return { toAdd, toRemove };
}
