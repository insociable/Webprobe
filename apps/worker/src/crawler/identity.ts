export const CRAWLER_PRODUCT = "WebProbe";
export const CRAWLER_VERSION = "0.1.0";
export const CRAWLER_INFO_URL = "https://webprobe.fr/robot";
export const DEFAULT_CRAWLER_USER_AGENT = `${CRAWLER_PRODUCT}/${CRAWLER_VERSION} (+${CRAWLER_INFO_URL})`;
export const CRAWLER_ROBOTS_TOKEN = CRAWLER_PRODUCT;

const LEGACY_DEFAULT_USER_AGENTS = new Set([
  "AgencyMonitor/1.0",
  "AgencyMonitor/0.1 (+site-maintenance-monitor)",
]);

export function crawlerUserAgent(env: NodeJS.ProcessEnv = process.env): string {
  const configured =
    env.WEBPROBE_USER_AGENT?.trim() || env.AGENCY_MONITOR_USER_AGENT?.trim();
  if (
    configured &&
    configured.length <= 200 &&
    !LEGACY_DEFAULT_USER_AGENTS.has(configured)
  ) {
    return configured;
  }
  return DEFAULT_CRAWLER_USER_AGENT;
}

export function crawlerRobotsToken(userAgent = crawlerUserAgent()): string {
  const token = userAgent.trim().split("/")[0]?.trim();
  return token && token.length > 0 ? token : CRAWLER_ROBOTS_TOKEN;
}
