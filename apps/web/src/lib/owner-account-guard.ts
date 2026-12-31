export function hostedOwnerIdentityConfigured(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return Boolean(
    env.WEBPROBE_OWNER_USER_ID?.trim() &&
      env.WEBPROBE_OWNER_ORGANIZATION_ID?.trim(),
  );
}

export function logMissingHostedOwnerIdentity(
  env: NodeJS.ProcessEnv = process.env,
): void {
  if (env.WEBPROBE_HOSTED_PLANS !== "1") return;
  if (hostedOwnerIdentityConfigured(env)) return;
  console.error(
    "Hosted owner identity is incomplete: WEBPROBE_OWNER_USER_ID or WEBPROBE_OWNER_ORGANIZATION_ID is missing",
  );
}

export function isProtectedOwnerAccount(
  userId: string,
  organizationIds: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const ownerUserId = env.WEBPROBE_OWNER_USER_ID?.trim();
  const ownerOrganizationId = env.WEBPROBE_OWNER_ORGANIZATION_ID?.trim();
  if (ownerUserId && userId === ownerUserId) return true;
  if (
    ownerOrganizationId &&
    organizationIds.some(
      (organizationId) => organizationId === ownerOrganizationId,
    )
  ) {
    return true;
  }
  return false;
}
