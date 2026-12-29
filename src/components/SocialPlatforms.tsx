import { Check, Copy, ExternalLink, MessageCircle, PlaySquare, Radio, Share2, X } from 'lucide-react';
import { useState } from 'react';
import type { Movie, SocialPlatformLink } from '../types';

export function SocialChannelsSection({ links }: { links: SocialPlatformLink[] }) {
  const visible = links.filter((l) => l.isEnabled);
  if (visible.length === 0) return null;

  const badgeStyle = (platform: SocialPlatformLink['platform']) => {
    switch (platform) {
      case 'youtube':
        return 'bg-[#DC2626]/20 text-[#FCA5A5]';
      case 'whatsapp':
        return 'bg-[#16A34A]/20 text-[#86EFAC]';
      case 'telegram':
        return 'bg-[#0284C7]/20 text-[#7DD3FC]';
      case 'facebook':
        return 'bg-[#2563EB]/20 text-[#93C5FD]';
      case 'tiktok':
        return 'bg-[#7C3AED]/30 text-[#DDD6FE]';
      case 'instagram':
        return 'bg-[#DB2777]/20 text-[#F9A8D4]';
      default:
        return 'bg-[#4C1D95]/40 text-[#DDD6FE]';
    }
  };

  return (
    <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
      <div className="mb-6 flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-medium text-[#E5C158]">Official Channels</p>
          <h2 className="mt-1 font-display text-2xl font-bold text-white sm:text-3xl">
            Follow VJ Emma Everywhere
          </h2>
        </div>
        <p className="max-w-md text-sm text-[#CBD5E1]">
          Catch free trailers on YouTube, instant premiere drops on WhatsApp &amp; Telegram, and highlights across every platform.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {visible.map((item) => (
          <a
            key={item.id}
            href={item.url}
            target="_blank"
            rel="noopener noreferrer"
            className="group flex flex-col justify-between rounded-xl border border-[#A78BFA]/20 bg-[#160B2C] p-4 transition-colors hover:border-[#7C3AED] hover:bg-[#211142]"
          >
            <div className="flex items-start justify-between gap-3">
              <span className={`inline-flex h-9 w-9 items-center justify-center rounded-lg ${badgeStyle(item.platform)}`}>
                {item.platform === 'youtube' ? (
                  <PlaySquare className="h-4 w-4" />
                ) : item.platform === 'whatsapp' || item.platform === 'telegram' ? (
                  <MessageCircle className="h-4 w-4" />
                ) : (
                  <Radio className="h-4 w-4" />
                )}
              </span>
              <ExternalLink className="h-4 w-4 text-[#A78BFA] opacity-60 transition-opacity group-hover:opacity-100" />
            </div>
            <div className="mt-4">
              <p className="font-display text-base font-semibold text-white">{item.label}</p>
              <p className="text-xs text-[#E5C158]">{item.handle}</p>
              <p className="mt-1.5 text-xs leading-relaxed text-[#CBD5E1]">{item.description}</p>
            </div>
          </a>
        ))}
      </div>
    </section>
  );
}

interface ShareMovieModalProps {
  movie: Movie;
  domain: string;
  onClose: () => void;
  onShared: (platform: string) => void;
}

export function ShareMovieModal({ movie, domain, onClose, onShared }: ShareMovieModalProps) {
  const [copied, setCopied] = useState(false);
  const shareUrl = `${domain.replace(/\/$/, '')}/movie/${movie.slug}`;
  const shareText = `Watch "${movie.title}" (${movie.releaseYear}) in Luo translation on VJ Emma True Light Production:`;

  const targets = [
    {
      key: 'whatsapp',
      label: 'WhatsApp',
      href: `https://wa.me/?text=${encodeURIComponent(`${shareText} ${shareUrl}`)}`,
      style: 'bg-[#16A34A] hover:bg-[#15803D]',
    },
    {
      key: 'facebook',
      label: 'Facebook',
      href: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`,
      style: 'bg-[#2563EB] hover:bg-[#1D4ED8]',
    },
    {
      key: 'telegram',
      label: 'Telegram',
      href: `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(shareText)}`,
      style: 'bg-[#0284C7] hover:bg-[#0369A1]',
    },
    {
      key: 'x',
      label: 'X / Twitter',
      href: `https://twitter.com/intent/tweet?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(shareText)}`,
      style: 'bg-[#334155] hover:bg-[#1E293B]',
    },
  ];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      onShared('copy_link');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-2xl border border-[#A78BFA]/30 bg-[#160B2C] p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Share2 className="h-5 w-5 text-[#E5C158]" />
            <h3 className="font-display text-lg font-bold text-white">Share Movie Preview</h3>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-[#CBD5E1] hover:bg-white/10">
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="mt-2 text-xs text-[#CBD5E1]">
          When friends receive this link on WhatsApp, Facebook, or Telegram, they see the movie poster &amp; description automatically while full playback stays protected.
        </p>

        {/* Simulated Open Graph social preview card */}
        <div className="mt-4 overflow-hidden rounded-xl border border-[#A78BFA]/25 bg-[#0D061A]">
          <div className="flex items-stretch">
            <div className="w-24 shrink-0 bg-[#211142]">
              {movie.posterUrl ? (
                <img src={movie.posterUrl} alt={movie.title} className="h-full w-full object-cover" referrerPolicy="no-referrer" />
              ) : (
                <div className="flex h-full items-center justify-center text-xs text-[#C4B5FD]">Poster</div>
              )}
            </div>
            <div className="flex min-w-0 flex-1 flex-col justify-center p-3">
              <span className="text-[11px] font-medium text-[#E5C158]">vjemma.site</span>
              <p className="mt-0.5 truncate font-display text-sm font-bold text-white">
                {movie.title} ({movie.releaseYear})
              </p>
              <p className="mt-1 line-clamp-2 text-xs text-[#CBD5E1]">{movie.description}</p>
            </div>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2">
          {targets.map((t) => (
            <a
              key={t.key}
              href={t.href}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => onShared(t.key)}
              className={`flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-xs font-semibold text-white transition-colors ${t.style}`}
            >
              {t.label}
            </a>
          ))}
        </div>

        <div className="mt-4 flex items-center gap-2 rounded-lg border border-[#A78BFA]/25 bg-[#0D061A] p-2">
          <input
            type="text"
            readOnly
            value={shareUrl}
            className="min-w-0 flex-1 bg-transparent px-2 text-xs text-[#DDD6FE] focus:outline-none"
          />
          <button
            onClick={handleCopy}
            className="flex items-center gap-1.5 rounded-lg bg-[#7C3AED] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#6D28D9] whitespace-nowrap shrink-0"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copied' : 'Copy Link'}
          </button>
        </div>
      </div>
    </div>
  );
}
