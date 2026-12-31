export type PageFailureReason =
  | "robots-blocked"
  | "timeout"
  | "http-4xx"
  | "http-5xx"
  | "too-large"
  | "navigation-failed"
  | "non-html";

export function classifyPageFailure(input: {
  navigationFailed: boolean;
  statusCode: number | null;
  timedOut?: boolean;
  tooLarge?: boolean;
  robotsBlocked?: boolean;
}): PageFailureReason | null {
  if (input.robotsBlocked) return "robots-blocked";
  if (input.tooLarge) return "too-large";
  if (input.timedOut) return "timeout";
  if (input.statusCode !== null && input.statusCode >= 500) return "http-5xx";
  if (input.statusCode !== null && input.statusCode >= 400) return "http-4xx";
  if (input.navigationFailed) return "navigation-failed";
  return null;
}

export function isDocumentTooLargeError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "DocumentTooLargeError" ||
      error.message === "Document too large")
  );
}

export function isTimeoutError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code =
    "code" in error && typeof error.code === "string" ? error.code : "";
  const name = error instanceof Error ? error.name : "";
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  return (
    code === "ETIMEDOUT" ||
    name === "TimeoutError" ||
    message.includes("timeout") ||
    message.includes("timed out")
  );
}
