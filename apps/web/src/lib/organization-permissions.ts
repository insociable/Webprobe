export type OrganizationRole = "owner" | "admin" | "member";

export function canManageOrganization(role: OrganizationRole): boolean {
  return role === "owner" || role === "admin";
}

export function canAssignOrganizationRole(
  actor: OrganizationRole,
  role: OrganizationRole,
): boolean {
  if (actor === "owner") return true;
  if (actor === "admin") return role === "admin" || role === "member";
  return false;
}

export function canManageMembershipTarget(
  actor: OrganizationRole,
  target: OrganizationRole,
): boolean {
  if (actor === "owner") return true;
  if (actor === "admin") return target !== "owner";
  return false;
}

export function organizationRoleLabel(role: OrganizationRole): string {
  if (role === "owner") return "Propriétaire";
  if (role === "admin") return "Administrateur";
  return "Membre";
}
