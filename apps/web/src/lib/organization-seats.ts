export const DEFAULT_ORGANIZATION_SEAT_LIMIT = 5;

/**
 * Seat-limit hook. Default: 5 seats per organisation on every plan.
 * Pending invitations count toward the limit at the call sites.
 * WEBPROBE_ORG_SEAT_LIMIT overrides the default when it is an integer >= 1.
 */
export async function getOrganizationSeatLimit(
  organizationId: string,
): Promise<number> {
  void organizationId;
  const raw = process.env.WEBPROBE_ORG_SEAT_LIMIT?.trim();
  if (!raw) return DEFAULT_ORGANIZATION_SEAT_LIMIT;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) {
    return DEFAULT_ORGANIZATION_SEAT_LIMIT;
  }
  return value;
}
