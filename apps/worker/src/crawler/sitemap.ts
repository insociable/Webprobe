import { gunzipSync } from "node:zlib";
import {
  DEFAULT_MAX_SITEMAP_BYTES,
  DEFAULT_MAX_SITEMAP_DEPTH,
  DEFAULT_MAX_SITEMAP_DOCUMENTS,
  DEFAULT_MAX_SITEMAP_URLS,
} from "./config.js";
import { canonicalizeCrawlUrl, isNonHtmlAssetUrl } from "./url-normalize.js";

export type SitemapDocumentKind = "urlset" | "index" | "unknown";

export type ParsedSitemapDocument = {
  kind: SitemapDocumentKind;
  urls: string[];
  nestedSitemaps: string[];
};

const LOC_PATTERN = /<loc\b[^>]*>([\s\S]*?)<\/loc>/gi;

function decodeLoc(value: string): string | null {
  const decoded = value
    .replace(/<!\[CDATA\[|\]\]>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .trim();
  return decoded || null;
}

export function decodeSitemapBody(
  body: Buffer,
  maxBytes = DEFAULT_MAX_SITEMAP_BYTES,
): string {
  const gzip = body.length >= 2 && body[0] === 0x1f && body[1] === 0x8b;
  const decoded = gzip ? gunzipSync(body, { maxOutputLength: maxBytes }) : body;
  if (decoded.byteLength > maxBytes) {
    const error = new Error(
      "Sitemap body exceeds configured limit",
    ) as NodeJS.ErrnoException;
    error.code = "ERR_RESPONSE_TOO_LARGE";
    throw error;
  }
  return decoded.toString("utf8");
}

export function parseSitemapDocument(contents: string): ParsedSitemapDocument {
  const locations: string[] = [];
  for (const match of contents.matchAll(LOC_PATTERN)) {
    const value = decodeLoc(match[1] ?? "");
    if (value) locations.push(value);
  }
  const unique = [...new Set(locations)];
  if (/<sitemapindex\b/i.test(contents)) {
    return { kind: "index", urls: [], nestedSitemaps: unique };
  }
  if (/<urlset\b/i.test(contents) || unique.length > 0) {
    return { kind: "urlset", urls: unique, nestedSitemaps: [] };
  }
  return { kind: "unknown", urls: [], nestedSitemaps: [] };
}

export type SitemapFetch = (url: string) => Promise<{
  statusCode: number;
  body: Buffer;
  finalUrl: string;
} | null>;

export async function collectSitemapPageUrls(input: {
  origin: string;
  robotsSitemaps?: readonly string[];
  fetchDocument: SitemapFetch;
  maxUrls?: number;
  maxDocuments?: number;
  maxDepth?: number;
}): Promise<string[]> {
  const origin = new URL(input.origin).origin;
  const maxUrls = input.maxUrls ?? DEFAULT_MAX_SITEMAP_URLS;
  const maxDocuments = input.maxDocuments ?? DEFAULT_MAX_SITEMAP_DOCUMENTS;
  const maxDepth = input.maxDepth ?? DEFAULT_MAX_SITEMAP_DEPTH;
  const seeds = [
    new URL("/sitemap.xml", origin).toString(),
    ...(input.robotsSitemaps ?? []),
  ];
  const queue: Array<{ url: string; depth: number }> = [];
  const seenDocuments = new Set<string>();
  const pageUrls: string[] = [];
  const seenPages = new Set<string>();

  for (const seed of seeds) {
    const canonical = canonicalizeCrawlUrl(seed);
    if (!canonical) continue;
    try {
      if (new URL(canonical).origin !== origin) continue;
    } catch {
      continue;
    }
    if (seenDocuments.has(canonical)) continue;
    seenDocuments.add(canonical);
    queue.push({ url: canonical, depth: 0 });
  }

  let fetched = 0;
  while (
    queue.length > 0 &&
    fetched < maxDocuments &&
    pageUrls.length < maxUrls
  ) {
    const current = queue.shift();
    if (!current) break;
    fetched += 1;
    const document = await input.fetchDocument(current.url);
    if (!document || document.statusCode < 200 || document.statusCode >= 300) {
      continue;
    }
    let parsed: ParsedSitemapDocument;
    try {
      parsed = parseSitemapDocument(decodeSitemapBody(document.body));
    } catch {
      continue;
    }

    if (parsed.kind === "index" && current.depth < maxDepth) {
      for (const nested of parsed.nestedSitemaps) {
        const canonical = canonicalizeCrawlUrl(nested);
        if (!canonical || seenDocuments.has(canonical)) continue;
        try {
          if (new URL(canonical).origin !== origin) continue;
        } catch {
          continue;
        }
        seenDocuments.add(canonical);
        queue.push({ url: canonical, depth: current.depth + 1 });
      }
      continue;
    }

    for (const raw of parsed.urls) {
      const canonical = canonicalizeCrawlUrl(raw);
      if (!canonical || seenPages.has(canonical)) continue;
      try {
        if (new URL(canonical).origin !== origin) continue;
      } catch {
        continue;
      }
      if (isNonHtmlAssetUrl(canonical)) continue;
      seenPages.add(canonical);
      pageUrls.push(canonical);
      if (pageUrls.length >= maxUrls) break;
    }
  }

  return pageUrls;
}
