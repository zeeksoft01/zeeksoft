import { Request } from 'express';
import { ProductModel, SiteSettingsModel } from '../models';
import { getInitialSettings } from '../utils/seedData';
import { env } from '../config/env';

const escapeAttr = (value: string): string =>
  String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

const toSlug = (input: string): string =>
  String(input || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

const resolveOrigin = (req: Request): string => {
  const rawHost = (req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim();
  if (rawHost && /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(rawHost)) {
    const isLocal = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(rawHost);
    const protoHeader = (req.get('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase();
    const proto = protoHeader === 'https' || req.protocol === 'https' || !isLocal ? 'https' : 'http';
    if (!isLocal) {
      return `${proto}://${rawHost}`;
    }
  }
  const configured = (env.appUrl || '').trim().replace(/\/$/, '');
  if (configured && /^https?:\/\//i.test(configured) && !configured.includes('MY_APP_URL')) {
    return configured;
  }
  return rawHost ? `http://${rawHost}` : 'http://localhost:3000';
};

const toAbsolutePublicUrl = (raw: string | undefined, origin: string, fallback: string): string => {
  const clean = (raw || '').trim();
  if (!clean) return fallback;
  if (/^https?:\/\//i.test(clean)) return clean;
  if (clean.startsWith('/')) return `${origin}${clean}`;
  return fallback;
};

const detectImageMime = (url: string): string => {
  if (/\.png(\?|$)/i.test(url)) return 'image/png';
  if (/\.webp(\?|$)/i.test(url)) return 'image/webp';
  if (/\.svg(\?|$)/i.test(url)) return 'image/svg+xml';
  return 'image/jpeg';
};

export interface PageSeoMetadata {
  title: string;
  description: string;
  canonicalUrl: string;
  siteName: string;
  ogType: 'website' | 'product';
  imageUrl: string;
  imageWidth: number;
  imageHeight: number;
  imageType: string;
  imageAlt: string;
  faviconUrl: string;
  themeColor: string;
  jsonLd: Record<string, unknown>;
}

const DEFAULT_META_CACHE_TTL_MS = 60_000;
let cachedSettings: { expiresAt: number; data: ReturnType<typeof getInitialSettings> } | null = null;

async function getSafeSettings() {
  if (cachedSettings && cachedSettings.expiresAt > Date.now()) {
    return cachedSettings.data;
  }
  const defaults = getInitialSettings();
  try {
    const doc = await SiteSettingsModel.findOne({ key: 'site_settings' }).lean();
    const merged = doc ? { ...defaults, ...doc } : defaults;
    cachedSettings = { data: merged, expiresAt: Date.now() + DEFAULT_META_CACHE_TTL_MS };
    return merged;
  } catch {
    return defaults;
  }
}

export const invalidateSeoCache = () => {
  cachedSettings = null;
};

export async function buildPageSeoMetadata(req: Request): Promise<PageSeoMetadata> {
  const settings = await getSafeSettings();
  const origin = resolveOrigin(req);
  const reqPath = (req.originalUrl || req.path || '/').split('?')[0] || '/';
  const canonicalUrl = `${origin}${reqPath === '/' ? '' : reqPath}`;

  const siteName = settings.storeName || 'Zeek Softwares';
  const defaultTitle = `${siteName} | ${settings.tagline || 'Premium AI Tools & Digital Software'}`.slice(0, 88);
  const defaultDesc =
    'Explore premium AI tools, creative software, and digital productivity apps at subsidized rates. Instant checkout with no account required — plus bonus rewards when you join Zeek Softwares.';
  const fallbackOgImage = `${origin}/og-share.jpg`;
  const customShareImage = toAbsolutePublicUrl(settings.socialShareImageUrl, origin, '');
  const shareImageUrl = customShareImage || fallbackOgImage;
  const faviconUrl = toAbsolutePublicUrl(
    settings.faviconUrl || settings.mobileIconUrl || settings.logoUrl,
    origin,
    `${origin}/og-share.jpg`
  );
  const themeColor = /^#[0-9a-fA-F]{6}$/.test(settings.primaryColor || '')
    ? (settings.primaryColor as string)
    : '#061B45';

  let title = defaultTitle;
  let description = defaultDesc;
  let ogType: 'website' | 'product' = 'website';
  let imageUrl = shareImageUrl;
  let imageWidth = 1376;
  let imageHeight = 768;
  let imageAlt = `${siteName} — ${settings.tagline || 'Premium AI Tools & Software'}`;

  let jsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: siteName,
    url: origin,
    logo: toAbsolutePublicUrl(settings.logoUrl || settings.faviconUrl, origin, shareImageUrl),
    description: defaultDesc,
    sameAs: [settings.telegramChannelUrl, settings.whatsappCommunityUrl].filter(
      (u) => typeof u === 'string' && /^https?:\/\//i.test(u)
    ),
  };

  // Match /product/:identifier or /?product=:identifier
  const productMatch = reqPath.match(/^\/product\/([^/]+)\/?$/i);
  const queryProduct = typeof req.query?.product === 'string' ? req.query.product.trim() : '';
  const identifier = decodeURIComponent(productMatch?.[1] || queryProduct || '').trim();

  if (identifier) {
    try {
      const products = await ProductModel.find({}).lean();
      const lower = identifier.toLowerCase();
      const found = products.find((p) => {
        const nameSlug = toSlug(p.name);
        const fullSlug = toSlug(`${p.name}-${p.duration}`);
        return (
          p.id.toLowerCase() === lower ||
          fullSlug === lower ||
          nameSlug === lower ||
          `${p.name}`.toLowerCase() === lower
        );
      });

      if (found) {
        ogType = 'product';
        title = `${found.name} (${found.duration}) — ₦${Number(found.price || 0).toLocaleString('en-NG')} | ${siteName}`;
        description = (found.shortDescription || defaultDesc).trim().slice(0, 180);
        const prodImg = toAbsolutePublicUrl(found.image, origin, '');
        // Social crawlers prefer raster images (JPEG/PNG/WEBP); use share banner when logo is SVG
        if (prodImg && !/\.svg(\?|$)/i.test(prodImg)) {
          imageUrl = prodImg;
          imageWidth = 1200;
          imageHeight = 630;
        }
        imageAlt = `${found.name} (${found.duration}) on ${siteName}`;
        jsonLd = {
          '@context': 'https://schema.org',
          '@type': 'Product',
          name: `${found.name} (${found.duration})`,
          description,
          image: [imageUrl],
          brand: { '@type': 'Brand', name: siteName },
          offers: {
            '@type': 'Offer',
            url: canonicalUrl,
            priceCurrency: 'NGN',
            price: Number(found.price || 0),
            availability: found.isAvailable !== false
              ? 'https://schema.org/InStock'
              : 'https://schema.org/OutOfStock',
          },
        };
      }
    } catch {
      // Keep default store metadata if DB query fails
    }
  } else if (reqPath === '/products') {
    title = `Software Catalog — Premium AI & Creative Tools | ${siteName}`;
    description =
      'Browse all subsidized AI tools, design apps, writing assistants, and productivity plans at Zeek Softwares. Buy instantly with or without an account.';
  } else if (reqPath === '/affiliate-guide') {
    title = `Earn With Us — Affiliate Partner Guide | ${siteName}`;
    description =
      'Learn how to earn recurring commissions promoting trusted AI tools and digital software with Zeek Softwares.';
  }

  return {
    title,
    description,
    canonicalUrl,
    siteName,
    ogType,
    imageUrl,
    imageWidth,
    imageHeight,
    imageType: detectImageMime(imageUrl),
    imageAlt,
    faviconUrl,
    themeColor,
    jsonLd,
  };
}

export function renderSeoHeadBlock(meta: PageSeoMetadata): string {
  const safeJsonLd = JSON.stringify(meta.jsonLd).replace(/</g, '\\u003c');
  return [
    `<title>${escapeAttr(meta.title)}</title>`,
    `<meta name="description" content="${escapeAttr(meta.description)}" />`,
    `<meta name="theme-color" content="${escapeAttr(meta.themeColor)}" />`,
    `<link rel="canonical" href="${escapeAttr(meta.canonicalUrl)}" />`,
    `<link rel="icon" href="${escapeAttr(meta.faviconUrl)}" />`,
    `<link rel="shortcut icon" href="${escapeAttr(meta.faviconUrl)}" />`,
    `<link rel="apple-touch-icon" href="${escapeAttr(meta.faviconUrl)}" />`,
    `<meta property="og:locale" content="en_NG" />`,
    `<meta property="og:type" content="${escapeAttr(meta.ogType)}" />`,
    `<meta property="og:site_name" content="${escapeAttr(meta.siteName)}" />`,
    `<meta property="og:title" content="${escapeAttr(meta.title)}" />`,
    `<meta property="og:description" content="${escapeAttr(meta.description)}" />`,
    `<meta property="og:url" content="${escapeAttr(meta.canonicalUrl)}" />`,
    `<meta property="og:image" content="${escapeAttr(meta.imageUrl)}" />`,
    `<meta property="og:image:secure_url" content="${escapeAttr(meta.imageUrl)}" />`,
    `<meta property="og:image:type" content="${escapeAttr(meta.imageType)}" />`,
    `<meta property="og:image:width" content="${meta.imageWidth}" />`,
    `<meta property="og:image:height" content="${meta.imageHeight}" />`,
    `<meta property="og:image:alt" content="${escapeAttr(meta.imageAlt)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escapeAttr(meta.title)}" />`,
    `<meta name="twitter:description" content="${escapeAttr(meta.description)}" />`,
    `<meta name="twitter:image" content="${escapeAttr(meta.imageUrl)}" />`,
    `<meta name="twitter:image:alt" content="${escapeAttr(meta.imageAlt)}" />`,
    `<script type="application/ld+json">${safeJsonLd}</script>`,
  ].join('\n    ');
}

const SEO_START_MARKER = '<!-- SEO_META_START -->';
const SEO_END_MARKER = '<!-- SEO_META_END -->';

export async function injectServerSideSeoHtml(html: string, req: Request): Promise<string> {
  const meta = await buildPageSeoMetadata(req);
  const block = `${SEO_START_MARKER}\n    ${renderSeoHeadBlock(meta)}\n    ${SEO_END_MARKER}`;
  if (html.includes(SEO_START_MARKER) && html.includes(SEO_END_MARKER)) {
    const startIdx = html.indexOf(SEO_START_MARKER);
    const endIdx = html.indexOf(SEO_END_MARKER) + SEO_END_MARKER.length;
    return `${html.slice(0, startIdx)}${block}${html.slice(endIdx)}`;
  }
  return html.replace('</head>', `    ${block}\n  </head>`);
}
