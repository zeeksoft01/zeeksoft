import dns from 'dns/promises';
import net from 'net';

export interface WebsiteMetadata {
  url: string;
  normalizedUrl: string;
  hostname: string;
  title: string;
  description: string;
  faviconUrl: string | null;
  siteName: string;
}

interface CacheEntry {
  data: WebsiteMetadata;
  expiresAt: number;
}

const CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const MAX_CACHE_ENTRIES = 300;
const REQUEST_TIMEOUT_MS = 6000;
const MAX_BODY_BYTES = 256 * 1024; // 256 KB
const MAX_REDIRECTS = 3;

const metadataCache = new Map<string, CacheEntry>();

function isPrivateOrBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 192 && b === 0 && parts[2] === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && parts[2] === 2) return true; // TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
  if (a === 198 && b === 51 && parts[2] === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && parts[2] === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

function isPrivateOrBlockedIpv6(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === '::' || lower === '::1') return true;
  if (lower.startsWith('fe80:') || lower.startsWith('fe8') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) {
    return true; // Link-local fe80::/10
  }
  if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // Unique local fc00::/7
  if (lower.startsWith('ff')) return true; // Multicast
  // IPv4-mapped IPv6 address (e.g. ::ffff:127.0.0.1)
  const v4Match = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (v4Match?.[1]) {
    return isPrivateOrBlockedIpv4(v4Match[1]);
  }
  // Hex form of IPv4-mapped IPv6 (e.g. ::ffff:7f00:1)
  const hexMatch = lower.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hexMatch) {
    const hi = parseInt(hexMatch[1], 16);
    const lo = parseInt(hexMatch[2], 16);
    const reconstructed = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
    return isPrivateOrBlockedIpv4(reconstructed);
  }
  return false;
}

function isBlockedIp(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) return isPrivateOrBlockedIpv4(ip);
  if (version === 6) return isPrivateOrBlockedIpv6(ip);
  return true;
}

function normalizeAndValidateUrl(rawUrl: string): URL | null {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || trimmed.length > 2048) return null;

  // Reject any explicit non-http(s) scheme like javascript:, file:, ftp:, data:
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) && !/^https?:\/\//i.test(trimmed)) {
    return null;
  }

  // Reject placeholder template URLs (e.g. https://example.com/{{orderId}})
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (!parsed.hostname || parsed.username || parsed.password) return null;

  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal' ||
    host === 'metadata'
  ) {
    return null;
  }

  // Must contain a dot if it's a hostname (reject bare intranet hostnames) or be a valid non-private IP
  const ipVersion = net.isIP(host.replace(/^\[|\]$/g, ''));
  if (ipVersion) {
    if (isBlockedIp(host.replace(/^\[|\]$/g, ''))) return null;
  } else if (!host.includes('.')) {
    return null;
  }

  return parsed;
}

async function assertHostResolvesPublicly(parsed: URL): Promise<void> {
  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) {
    if (isBlockedIp(host)) {
      throw new Error('Blocked destination address.');
    }
    return;
  }

  const results = await dns.lookup(host, { all: true, verbatim: true });
  if (!results.length) {
    throw new Error('Could not resolve website host.');
  }
  for (const record of results) {
    if (isBlockedIp(record.address)) {
      throw new Error('Blocked private or internal destination address.');
    }
  }
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function extractAttr(tag: string, attrName: string): string | null {
  const regex = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>\\x60]+))`, 'i');
  const match = tag.match(regex);
  return match ? (match[1] ?? match[2] ?? match[3] ?? '').trim() : null;
}

function extractMetaContent(html: string, keys: string[]): string {
  const metaTags = html.match(/<meta\b[^>]*>/gi) || [];
  const lowerKeys = new Set(keys.map((k) => k.toLowerCase()));
  for (const tag of metaTags) {
    const prop = (extractAttr(tag, 'property') || extractAttr(tag, 'name') || '').toLowerCase();
    if (lowerKeys.has(prop)) {
      const content = extractAttr(tag, 'content');
      if (content && content.trim()) {
        return decodeHtmlEntities(content).slice(0, 220);
      }
    }
  }
  return '';
}

function extractFaviconUrl(html: string, baseUrl: string): string | null {
  const linkTags = html.match(/<link\b[^>]*>/gi) || [];
  let bestHref: string | null = null;
  let bestScore = -1;

  for (const tag of linkTags) {
    const rel = (extractAttr(tag, 'rel') || '').toLowerCase();
    if (!rel.includes('icon')) continue;
    const href = extractAttr(tag, 'href');
    if (!href || /^data:/i.test(href)) continue;

    let score = 1;
    if (rel.includes('apple-touch-icon')) score = 4;
    else if (rel.includes('shortcut icon')) score = 2;
    else if (rel === 'icon') score = 3;

    if (score > bestScore) {
      bestScore = score;
      bestHref = href;
    }
  }

  const candidate = bestHref || '/favicon.ico';
  try {
    const resolved = new URL(candidate, baseUrl);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return null;
    if (normalizeAndValidateUrl(resolved.href) === null) return null;
    return resolved.href;
  } catch {
    return null;
  }
}

function extractTitle(html: string): string {
  const ogTitle = extractMetaContent(html, ['og:title', 'twitter:title']);
  if (ogTitle) return ogTitle.slice(0, 140);

  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  if (titleMatch?.[1]) {
    const decoded = decodeHtmlEntities(titleMatch[1]);
    if (decoded) return decoded.slice(0, 140);
  }
  return '';
}

async function readResponseTextLimited(response: globalThis.Response, maxBytes: number): Promise<string> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        const remaining = maxBytes - (total - value.byteLength);
        if (remaining > 0) chunks.push(value.subarray(0, remaining));
        await reader.cancel().catch(() => {});
        break;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(chunks.reduce((acc, c) => acc + c.byteLength, 0));
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(combined);
}

function setCache(key: string, data: WebsiteMetadata): void {
  if (metadataCache.size >= MAX_CACHE_ENTRIES) {
    const firstKey = metadataCache.keys().next().value;
    if (firstKey) metadataCache.delete(firstKey);
  }
  metadataCache.set(key, {
    data,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
}

function formatFallbackSiteName(hostname: string): string {
  const clean = hostname.replace(/^www\./i, '');
  const base = clean.split('.')[0] || clean;
  return base.charAt(0).toUpperCase() + base.slice(1);
}

export async function fetchWebsiteMetadata(rawUrl: string): Promise<WebsiteMetadata> {
  const validated = normalizeAndValidateUrl(rawUrl);
  if (!validated) {
    throw new Error('Please provide a valid public http:// or https:// website URL.');
  }

  const cacheKey = validated.href;
  const cached = metadataCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  await assertHostResolvesPublicly(validated);

  const fallbackResult: WebsiteMetadata = {
    url: rawUrl,
    normalizedUrl: validated.href,
    hostname: validated.hostname.replace(/^www\./i, ''),
    title: formatFallbackSiteName(validated.hostname),
    description: '',
    faviconUrl: `https://www.google.com/s2/favicons?domain=${encodeURIComponent(validated.hostname)}&sz=64`,
    siteName: formatFallbackSiteName(validated.hostname),
  };

  let currentUrl = validated;
  let response: globalThis.Response | null = null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      await assertHostResolvesPublicly(currentUrl);
      const res = await fetch(currentUrl.href, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; LinkPreviewBot/1.0)',
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1',
          'Accept-Language': 'en-US,en;q=0.8',
        },
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location || hop === MAX_REDIRECTS) {
          response = null;
          break;
        }
        const nextUrl = normalizeAndValidateUrl(new URL(location, currentUrl.href).href);
        if (!nextUrl) {
          throw new Error('Redirect target is not a valid public URL.');
        }
        currentUrl = nextUrl;
        continue;
      }

      response = res;
      break;
    }

    if (!response || !response.ok) {
      setCache(cacheKey, fallbackResult);
      return fallbackResult;
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('text/html') && !contentType.includes('application/xhtml')) {
      setCache(cacheKey, fallbackResult);
      return fallbackResult;
    }

    const html = await readResponseTextLimited(response, MAX_BODY_BYTES);
    const title = extractTitle(html) || fallbackResult.title;
    const description = extractMetaContent(html, [
      'og:description',
      'description',
      'twitter:description',
    ]);
    const siteName =
      extractMetaContent(html, ['og:site_name']) || formatFallbackSiteName(currentUrl.hostname);
    const extractedIcon = extractFaviconUrl(html, currentUrl.href);

    const data: WebsiteMetadata = {
      url: rawUrl,
      normalizedUrl: currentUrl.href,
      hostname: currentUrl.hostname.replace(/^www\./i, ''),
      title,
      description,
      faviconUrl: extractedIcon || fallbackResult.faviconUrl,
      siteName: siteName.slice(0, 80),
    };

    setCache(cacheKey, data);
    return data;
  } catch (err) {
    // Re-throw security validation errors explicitly; gracefully fall back on remote network timeouts
    if (err instanceof Error && /blocked|redirect target/i.test(err.message)) {
      throw err;
    }
    setCache(cacheKey, fallbackResult);
    return fallbackResult;
  } finally {
    clearTimeout(timer);
  }
}
