const ALLOWED_PREFIXES = [
  "/invitations/",
  "/dashboard",
  "/onboarding",
  "/equipe",
  "/sites",
  "/organizations/",
  "/abonnement",
];

export function safeInternalPath(
  raw: string | null | undefined,
): string | null {
  if (!raw) return null;
  const value = raw.trim();
  if (
    !value.startsWith("/") ||
    value.startsWith("//") ||
    value.includes("\\")
  ) {
    return null;
  }
  if (value.includes("://")) return null;
  const pathOnly = value.split("?")[0] ?? value;
  if (
    !ALLOWED_PREFIXES.some(
      (prefix) => pathOnly === prefix || pathOnly.startsWith(prefix),
    )
  ) {
    return null;
  }
  return value;
}
