export type OrganizationSeatLimit = number | null;

/**
 * Seat-limit hook. `null` means unlimited.
 * Plans are not enforced here: pricing remains a product decision.
 * A later mapping could read the hosted plan (free / Pro / owner) and
 * return a numeric cap without changing invitation call sites.
 */
export async function getOrganizationSeatLimit(
  organizationId: string,
): Promise<OrganizationSeatLimit> {
  void organizationId;
  const raw = process.env.WEBPROBE_ORG_SEAT_LIMIT?.trim();
  if (!raw) return null;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) return null;
  return value;
}
