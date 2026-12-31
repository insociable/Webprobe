const TRACKING_PARAM_EXACT = new Set([
  "fbclid",
  "gclid",
  "gbraid",
  "wbraid",
  "mc_cid",
  "mc_eid",
  "igshid",
  "mkt_tok",
  "vero_id",
  "_hsenc",
  "_hsmi",
  "yclid",
  "msclkid",
]);

const NON_HTML_EXTENSIONS = new Set([
  "7z",
  "avi",
  "bmp",
  "css",
  "csv",
  "doc",
  "docx",
  "eot",
  "gif",
  "gz",
  "ico",
  "jpeg",
  "jpg",
  "js",
  "json",
  "map",
  "mov",
  "mp3",
  "mp4",
  "mpeg",
  "ogg",
  "otf",
  "pdf",
  "png",
  "ppt",
  "pptx",
  "rar",
  "rss",
  "svg",
  "tar",
  "tif",
  "tiff",
  "ttf",
  "txt",
  "wav",
  "webm",
  "webp",
  "woff",
  "woff2",
  "xls",
  "xlsx",
  "xml",
  "zip",
]);

function isTrackingParam(name: string): boolean {
  const key = name.trim().toLowerCase();
  return key.startsWith("utm_") || TRACKING_PARAM_EXACT.has(key);
}

export function canonicalizeCrawlUrl(rawUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return null;
  }

  url.hash = "";
  url.hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  if (
    (url.protocol === "http:" && url.port === "80") ||
    (url.protocol === "https:" && url.port === "443")
  ) {
    url.port = "";
  }

  const kept = new URLSearchParams();
  for (const [name, value] of url.searchParams.entries()) {
    if (!isTrackingParam(name)) {
      kept.append(name, value);
    }
  }
  const search = kept.toString();
  url.search = search ? `?${search}` : "";

  if (!url.pathname) {
    url.pathname = "/";
  }

  return url.toString();
}

/** Identity used only to dedupe visited pages: `/x` and `/x/` are the same visit. */
export function crawlVisitKey(rawUrl: string): string | null {
  const canonical = canonicalizeCrawlUrl(rawUrl);
  if (!canonical) return null;
  const url = new URL(canonical);
  if (url.pathname.length > 1 && url.pathname.endsWith("/")) {
    url.pathname = url.pathname.replace(/\/+$/, "");
  }
  return url.toString();
}

export function isNonHtmlAssetUrl(rawUrl: string): boolean {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return false;
  }
  const pathname = url.pathname.toLowerCase();
  const lastSegment = pathname.split("/").pop() ?? "";
  const dot = lastSegment.lastIndexOf(".");
  if (dot <= 0 || dot === lastSegment.length - 1) {
    return false;
  }
  return NON_HTML_EXTENSIONS.has(lastSegment.slice(dot + 1));
}

export function crawlPathDepth(rawUrl: string): number {
  try {
    const pathname = new URL(rawUrl).pathname;
    if (pathname === "/" || pathname === "") return 0;
    return pathname.split("/").filter(Boolean).length;
  } catch {
    return 99;
  }
}
