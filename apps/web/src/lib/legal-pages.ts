import { notFound } from "next/navigation";

export function legalPagesEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env.WEBPROBE_LEGAL_PAGES_ENABLED === "1";
}

export function requireLegalPagesEnabled(): void {
  if (!legalPagesEnabled()) {
    notFound();
  }
}
