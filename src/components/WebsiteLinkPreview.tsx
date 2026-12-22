import React, { useEffect, useState } from 'react';
import { Globe, ExternalLink, Loader2 } from 'lucide-react';
import { api, WebsiteMetadata } from '../api/client';

interface WebsiteLinkPreviewProps {
  url?: string;
  compact?: boolean;
  className?: string;
}

const isCandidatePublicUrl = (value: string): boolean => {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length < 4 || trimmed.includes('{{')) return false;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) && !/^https?:\/\//i.test(trimmed)) {
    return false;
  }
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (!parsed.hostname || !parsed.hostname.includes('.')) return false;
    if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.)/i.test(parsed.hostname)) return false;
    if (/^https?:\/\/(wa\.me|api\.whatsapp\.com)/i.test(parsed.href)) return false;
    return true;
  } catch {
    return false;
  }
};

export const WebsiteLinkPreview: React.FC<WebsiteLinkPreviewProps> = ({
  url = '',
  compact = false,
  className = '',
}) => {
  const [loading, setLoading] = useState(false);
  const [metadata, setMetadata] = useState<WebsiteMetadata | null>(null);
  const [iconFailed, setIconFailed] = useState(false);

  useEffect(() => {
    const trimmed = url.trim();
    if (!isCandidatePublicUrl(trimmed)) {
      setMetadata(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setIconFailed(false);
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await api.fetchWebsiteMetadata(trimmed);
        if (!cancelled) {
          setMetadata(res);
        }
      } catch {
        if (!cancelled) {
          setMetadata(null);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }, 450);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [url]);

  if (!loading && !metadata) return null;

  if (loading && !metadata) {
    return (
      <div
        className={`flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-500 ${className}`}
      >
        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#FF7900] shrink-0" />
        <span>Detecting website title & icon...</span>
      </div>
    );
  }

  if (!metadata) return null;

  if (compact) {
    return (
      <a
        href={metadata.normalizedUrl}
        target="_blank"
        rel="noopener noreferrer"
        className={`inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 hover:border-[#FF7900]/50 transition-colors max-w-full ${className}`}
      >
        {metadata.faviconUrl && !iconFailed ? (
          <img
            src={metadata.faviconUrl}
            alt=""
            className="w-4 h-4 rounded-sm object-contain shrink-0"
            referrerPolicy="no-referrer"
            onError={() => setIconFailed(true)}
          />
        ) : (
          <Globe className="w-4 h-4 text-[#061B45] shrink-0" />
        )}
        <span className="text-[11px] font-bold text-[#061B45] truncate">{metadata.title}</span>
        <span className="text-[10px] text-slate-400 truncate hidden sm:inline">
          ({metadata.hostname})
        </span>
      </a>
    );
  }

  return (
    <div
      className={`flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm ${className}`}
    >
      <div className="w-9 h-9 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-center shrink-0 overflow-hidden">
        {metadata.faviconUrl && !iconFailed ? (
          <img
            src={metadata.faviconUrl}
            alt=""
            className="w-5 h-5 object-contain"
            referrerPolicy="no-referrer"
            onError={() => setIconFailed(true)}
          />
        ) : (
          <Globe className="w-4 h-4 text-[#061B45]" />
        )}
      </div>
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex items-center gap-1.5">
          <p className="text-xs font-extrabold text-[#061B45] truncate">{metadata.title}</p>
          <a
            href={metadata.normalizedUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-slate-400 hover:text-[#FF7900] shrink-0"
            title="Open website"
          >
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
        <p className="text-[10px] font-mono text-slate-500 truncate">{metadata.hostname}</p>
        {metadata.description && (
          <p className="text-[11px] text-slate-600 line-clamp-2 leading-snug pt-0.5">
            {metadata.description}
          </p>
        )}
      </div>
    </div>
  );
};
